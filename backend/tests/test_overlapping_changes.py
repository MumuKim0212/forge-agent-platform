"""ADR 0009 §Amendment 2026-12-24: a change made from an outdated confirmed version is refused.

Two change requests sent one after the other are both staged from the same `confirmed_ref` (the
worker is serial, so the first one's confirmed deployment cannot run until the second build ends).
Confirming both used to deploy an image without the first change while git merged the two into a
tree nobody built or checked.

The git side is real: the executor's own staging, `publish_build`, the `local` provider and
`execute_deployment`'s merge. Only the containers are doubles, and an "image" is the tree that was
published. No Docker, no network.
"""

from __future__ import annotations

import os
import subprocess
from datetime import datetime, timedelta, timezone

import pytest

from app.models.build import Build
from app.models.deployment import Deployment, DeploymentStatus
from app.services.deploy import DeployConflictError, execute_deployment, misses_a_confirmed_change
from app.services.local_git_provider import LocalGitProvider
from app.services.publish import publish_build
from app.services.sandbox_build_executor import SandboxBuildExecutor
from tests.test_deploy_service import (  # noqa: F401 - fixtures
    FakeDeployManager,
    _confirm,
    _fake_data_services,
    _make_build,
    project,
)

T0 = datetime.now(timezone.utc) - timedelta(hours=1)
CREATED = {"app/title.txt": "old\n", "app/colour.txt": "old\n"}


def _tree(root) -> dict[str, str]:
    return {
        os.path.relpath(os.path.join(base, name), root).replace(os.sep, "/"): open(
            os.path.join(base, name), encoding="utf-8"
        ).read()
        for base, _dirs, files in os.walk(root)
        for name in files
    }


class World:
    """One project with a deployed first build, and what the platform does for each later one."""

    def __init__(self, db, project, tmp_path):
        self.db, self.project, self.tmp_path = db, project, tmp_path
        self.provider = LocalGitProvider(root=str(tmp_path / "git"))
        self.repo = self.provider.create_repo(name=project.id)
        self.manager = FakeDeployManager()
        self.images: dict[str, dict[str, str]] = {}
        (tmp_path / "skeleton").mkdir()
        self.minute = 0
        self.deploy(self.finish(self.start("first", type="create"), CREATED))

    def start(self, key, *, type="modify") -> Build:
        """The build is claimed and its workspace staged by the executor's own code."""
        self.minute += 1
        build = _make_build(
            self.db, self.project, build_id=key, image_ref=key, diff_ref=None, created_at=T0 + timedelta(minutes=self.minute)
        )
        build.type, build.status = type, "RUNNING"
        workspace = self.tmp_path / f"ws-{key}"
        workspace.mkdir()
        if type == "modify":
            executor = SandboxBuildExecutor(docker_client=object(), git_provider=self.provider)
            executor._stage_workspace(build, str(workspace))
        self.db.commit()
        return build

    def finish(self, build, edits) -> Build:
        workspace = self.tmp_path / f"ws-{build.id}"
        for name, text in edits.items():
            (workspace / name).parent.mkdir(parents=True, exist_ok=True)
            (workspace / name).write_text(text, encoding="utf-8", newline="\n")
        self.images[build.id] = _tree(workspace)
        build.diff_ref = publish_build(
            provider=self.provider, repo=self.repo, workspace_dir=str(workspace), input_dir=str(self.tmp_path / "none"),
            template_skeleton_dir=str(self.tmp_path / "skeleton"), protected_paths=[], branch=f"forge-build-{build.id}",
            base_branch="main", pr_title="t", pr_body="b",
        ).diff_ref
        build.status = "SUCCEEDED"
        self.db.commit()
        return build

    def run(self, deployment):
        execute_deployment(self.db, deployment, manager=self.manager, git_provider=self.provider)
        self.db.refresh(deployment)
        self.db.refresh(self.project)
        return deployment

    def deploy(self, build):
        deployment = self.run(_confirm(self.db, self.project, build))
        assert deployment.status == DeploymentStatus.ACTIVE
        return deployment

    @property
    def live(self) -> dict[str, str]:
        return self.images[self.manager.started[-1]["image_ref"]]

    @property
    def confirmed_tree(self) -> dict[str, str]:
        def git(*args):
            return subprocess.run(
                ["git", "-C", self.repo.clone_url, *args], check=True, capture_output=True, text=True, encoding="utf-8"
            ).stdout

        ref = self.project.confirmed_ref
        return {name: git("show", f"{ref}:{name}") for name in git("ls-tree", "-r", "--name-only", ref).split()}


@pytest.fixture()
def world(db_session, project, tmp_path):  # noqa: F811
    return World(db_session, project, tmp_path)


def _overlap(world) -> Build:
    """A is confirmed while B, staged from the same version, is still building. Returns B, finished."""
    a = world.finish(world.start("a"), {"app/title.txt": "NEW TITLE\n"})
    b = world.start("b")
    confirmed = _confirm(world.db, world.project, a)  # accepted: A is the latest successful build
    world.finish(b, {"app/colour.txt": "NEW COLOUR\n"})
    assert world.run(confirmed).status == DeploymentStatus.ACTIVE  # the worker gets to it after B
    return b


def test_an_overlapping_change_is_refused_and_the_first_one_stays_live(world):
    b = _overlap(world)

    with pytest.raises(DeployConflictError) as refused:
        _confirm(world.db, world.project, b)

    assert refused.value.code == "BASE_OUTDATED"
    assert "change request again" in str(refused.value)
    assert world.live == {"app/title.txt": "NEW TITLE\n", "app/colour.txt": "old\n"}
    assert world.live == world.confirmed_tree


def test_the_worker_refuses_an_outdated_build_whose_confirm_slipped_through(world):
    """A confirm that read the project just before the first change was merged leaves this row."""
    b = _overlap(world)
    slipped = Deployment(
        project_id=world.project.id, build_id=b.id, confirmed_by_id=world.project.owner_id, status=DeploymentStatus.DEPLOYING
    )
    world.db.add(slipped)
    world.db.commit()

    world.run(slipped)

    assert (slipped.status, slipped.failure_reason) == (DeploymentStatus.FAILED, "MERGE_FAILED")
    assert world.live == {"app/title.txt": "NEW TITLE\n", "app/colour.txt": "old\n"}
    assert world.live == world.confirmed_tree


def test_the_same_change_sent_again_is_built_on_the_current_version_and_accepted(world):
    _overlap(world)

    again = world.finish(world.start("b2"), {"app/colour.txt": "NEW COLOUR\n"})
    world.deploy(again)

    assert world.live == {"app/title.txt": "NEW TITLE\n", "app/colour.txt": "NEW COLOUR\n"}
    assert world.live == world.confirmed_tree


def test_a_build_still_queued_when_the_first_is_confirmed_is_not_outdated(world):
    """Staging reads `confirmed_ref` when the build starts, not when it was requested."""
    a = world.finish(world.start("a"), {"app/title.txt": "NEW TITLE\n"})
    world.deploy(a)
    b = world.finish(world.start("b"), {"app/colour.txt": "NEW COLOUR\n"})

    world.deploy(b)

    assert world.live == {"app/title.txt": "NEW TITLE\n", "app/colour.txt": "NEW COLOUR\n"}


def test_an_earlier_change_that_was_never_confirmed_does_not_block_the_later_one(world):
    world.finish(world.start("a"), {"app/title.txt": "NEW TITLE\n"})
    b = world.finish(world.start("b"), {"app/colour.txt": "NEW COLOUR\n"})

    world.deploy(b)

    assert world.live == {"app/title.txt": "old\n", "app/colour.txt": "NEW COLOUR\n"}


def test_confirming_the_same_build_again_stays_possible(world):
    """Its own merge moved `confirmed_ref`, so `base_ref` alone would call it outdated."""
    a = world.finish(world.start("a"), {"app/title.txt": "NEW TITLE\n"})
    world.deploy(a)
    assert world.project.confirmed_ref not in (None, a.base_ref)

    world.deploy(a)

    assert world.live == world.confirmed_tree


def test_a_build_that_was_merged_but_never_went_live_can_be_confirmed_again(world, monkeypatch):
    """The merge is committed before the activation, so a failure between the two leaves
    `confirmed_ref` on this build's merge commit and the previous deployment live."""
    def _flip_fails(*_args):
        raise RuntimeError("the flip failed")

    a = world.finish(world.start("a"), {"app/title.txt": "NEW TITLE\n"})
    with monkeypatch.context() as broken:
        broken.setattr("app.services.deploy._activate", _flip_fails)
        failed = world.run(_confirm(world.db, world.project, a))
    assert (failed.status, failed.failure_reason) == (DeploymentStatus.FAILED, "ROUTE_FAILED")
    assert a.base_ref != world.project.confirmed_ref == a.merged_ref

    world.deploy(a)

    assert world.live == world.confirmed_tree


def test_the_executor_records_the_version_it_staged(world):
    before = world.project.confirmed_ref

    build = world.start("a")

    assert before is not None and build.base_ref == before


def test_a_build_with_no_recorded_base_is_not_judged(world):
    """A create build, and a build from before the column."""
    a = world.finish(world.start("a"), {"app/title.txt": "NEW TITLE\n"})
    a.base_ref = None
    world.project.confirmed_ref = "0" * 40

    assert misses_a_confirmed_change(world.project, a) is False
