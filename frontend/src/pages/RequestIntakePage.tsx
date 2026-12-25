import { useState } from "react";
import { useNavigate } from "react-router-dom";

import { transportErrorMessage } from "../api/client";
import { projectsApi } from "../api/projects";
import {
  NL_REQUEST_MAX_CHARS,
  PROJECT_NAME_MAX_CHARS,
  isAnyOverLimit,
  lengthError,
  lengthHint,
  lengthNotice,
  tooLongMessage,
} from "../api/requestLimits";
import { teamsApi, templatesApi } from "../api/templates";
import { keep, readKept } from "../browserStorage";
import { PipelineSteps } from "../components/Pipeline";
import { Alert, Button, EmptyState, Field, Input, Select, Skeleton, Textarea } from "../components/ui";
import { useIdentity } from "../context/IdentityContext";
import { useLoaderOnChange } from "../loading/useLoader";
import type { Team, Template } from "../types/api";
import {
  EMPTY_DRAFT,
  REQUEST_EXAMPLES,
  draftFrom,
  draftKey,
  draftToKeep,
  exampleReplacesOwnWords,
  startedFrom,
  type RequestDraft,
  type RequestExample,
} from "./requestDraft";

const REQUEST_ID = "intake-nl-request";

/**
 * What the submit handler says when `POST /projects` fails.
 *
 * `api/client.ts` maps a non-2xx response to a thrown `ApiError`, which
 * `extends Error` — so the previous `err instanceof Error ? err.message :
 * "<Korean>"` always took the `err.message` branch, putting the backend's
 * `detail` on screen instead of the Korean fallback that call site wrote.
 *
 * One failure gets its own Korean message: a 422 saying the request or
 * the name is over its length limit (a stale tab, another client). The inputs
 * below do not cut the text; they keep it, show the count, and disable submit
 * while it is over the limit (`isIntakeSubmitBlocked`), so this message is the
 * backstop for a request that got past them. Anything else is still the fallback.
 */
export function requestIntakeFailureMessage(err: unknown, fallback: string): string {
  return tooLongMessage(err) ?? fallback;
}

/** Submit is blocked while the name or the request is over its limit;
 * the text is never cut to fit. A named predicate so a `node`-env test reaches it. */
export function isIntakeSubmitBlocked(name: string, nlRequest: string): boolean {
  return isAnyOverLimit([
    { text: name, max: PROJECT_NAME_MAX_CHARS },
    { text: nlRequest, max: NL_REQUEST_MAX_CHARS },
  ]);
}

/** What the intake page says when the template and team lists cannot be loaded. A dead
 * server is told as such; anything else is the one plain sentence. Never the server's own text. */
export function intakeLoadFailureMessage(err: unknown): string {
  return transportErrorMessage(err) ?? "템플릿과 팀 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.";
}

/** Which of the page's states to show. The form needs both lists: a template and a team are
 * required, so a form over an empty select can only end in the browser's "please fill" tooltip,
 * which explains nothing. Each way the lists can fail to be usable is its own view, with its own
 * words, ahead of the form. A named predicate so a `node`-env test reaches it. */
export type IntakeView = "loading" | "error" | "no-templates" | "no-teams" | "form";

export function intakeViewFor(load: {
  loading: boolean;
  error: string | null;
  lists: { templates: readonly unknown[]; teams: readonly unknown[] } | null;
}): IntakeView {
  if (load.loading) return "loading";
  if (load.error !== null) return "error";
  // Settled with neither a result nor an error cannot happen; if it ever does, waiting is honest
  // and showing the form is not.
  if (load.lists === null) return "loading";
  if (load.lists.templates.length === 0) return "no-templates";
  if (load.lists.teams.length === 0) return "no-teams";
  return "form";
}

export function RequestIntakePage() {
  const navigate = useNavigate();
  const { currentUser } = useIdentity();
  const lists = useLoaderOnChange<{ templates: Template[]; teams: Team[] }>(
    async (signal) => {
      const [templates, teams] = await Promise.all([
        templatesApi.list({ signal }),
        teamsApi.list({ signal }),
      ]);
      return { templates, teams };
    },
    [],
    intakeLoadFailureMessage,
  );
  const templates: Template[] = lists.data?.templates ?? [];
  const teams: Team[] = lists.data?.teams ?? [];
  const view = intakeViewFor({ loading: lists.loading, error: lists.error, lists: lists.data });
  const keptAs = draftKey(currentUser?.id ?? "");
  const [draft, setDraft] = useState(() => draftFrom(readKept(keptAs)));
  const [restored, setRestored] = useState(() => draftToKeep(draft) !== null);
  const { name, templateId, teamId, nlRequest } = draft;
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The selects start on their first option; a choice the user made replaces it, while it is still offered.
  const chosenTemplateId = templates.some((t) => t.id === templateId) ? templateId : (templates[0]?.id ?? "");
  const chosenTeamId = teams.some((t) => t.id === teamId) ? teamId : (teams[0]?.id ?? "");

  function write(next: RequestDraft) {
    setDraft(next);
    keep(keptAs, draftToKeep(next));
  }

  function startFrom(example: RequestExample) {
    if (exampleReplacesOwnWords(draft) && !window.confirm("쓰던 요청 내용을 지우고 예시로 바꾸시겠습니까?")) return;
    write(startedFrom(example, draft));
    setRestored(false);
    document.getElementById(REQUEST_ID)?.focus();
  }

  function startOver() {
    if (!window.confirm("쓰던 내용을 지우고 새로 쓰시겠습니까?")) return;
    write(EMPTY_DRAFT);
    setRestored(false);
    document.getElementById(REQUEST_ID)?.focus();
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isIntakeSubmitBlocked(name, nlRequest)) return;
    setError(null);
    setSubmitting(true);
    try {
      const project = await projectsApi.create({ name, template_id: chosenTemplateId, team_id: chosenTeamId, nl_request: nlRequest });
      keep(keptAs, null);
      navigate(`/projects/${project.id}`);
    } catch (err) {
      setError(requestIntakeFailureMessage(err, "요청 제출에 실패했습니다."));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div>
      {view === "loading" && <Skeleton label="템플릿과 팀 목록을 불러오는 중" />}
      {view === "error" && (
        <div>
          <Alert variant="error" live>
            {lists.error}
          </Alert>
          <Button variant="secondary" className="mt-3" onClick={() => void lists.reload()}>
            다시 시도
          </Button>
        </div>
      )}
      {view === "no-templates" && (
        <EmptyState
          title="사용할 수 있는 템플릿이 없습니다"
          description="플랫폼에 등록된 템플릿이 없어 새 요청을 만들 수 없습니다. 플랫폼 관리자에게 문의해 주세요."
        />
      )}
      {view === "no-teams" && (
        <EmptyState
          title="선택할 수 있는 팀이 없습니다"
          description="플랫폼에 등록된 팀이 없어 새 요청을 만들 수 없습니다. 플랫폼 관리자에게 문의해 주세요."
        />
      )}
      {view === "form" && (
        <div className="grid items-start gap-x-16 gap-y-12 lg:grid-cols-[minmax(0,1fr)_18rem]">
          <form onSubmit={handleSubmit}>
            {restored && (
              <Alert variant="info" className="mb-6">
                지난번에 쓰던 내용을 불러왔습니다.{" "}
                <Button variant="secondary" size="sm" onClick={startOver}>
                  새로 쓰기
                </Button>
              </Alert>
            )}
            <div role="group" aria-labelledby="intake-examples" className="mb-5">
              <p id="intake-examples" className="mb-2 text-sm text-slate-600 dark:text-slate-300">
                업무별 예시를 골라 우리 팀에 맞게 고쳐 쓸 수 있습니다.
              </p>
              <div className="flex flex-wrap gap-2">
                {REQUEST_EXAMPLES.map((example) => (
                  <Button key={example.task} variant="secondary" size="sm" onClick={() => startFrom(example)}>
                    {example.task}
                  </Button>
                ))}
              </div>
            </div>
            <Field
              label="요청 내용"
              htmlFor={REQUEST_ID}
              hint={lengthHint(nlRequest, NL_REQUEST_MAX_CHARS)}
              error={lengthError(nlRequest, NL_REQUEST_MAX_CHARS)}
              errorNotice={lengthNotice("요청 내용")}
              required
              className="mb-6"
            >
              <Textarea
                id={REQUEST_ID}
                value={nlRequest}
                onChange={(e) => write({ ...draft, nlRequest: e.target.value })}
                invalid={lengthError(nlRequest, NL_REQUEST_MAX_CHARS) !== undefined}
                required
                rows={8}
                placeholder="예: 팀원들이 휴가를 신청하고 승인 현황을 볼 수 있는 도구를 만들어줘"
              />
            </Field>
            <Field
              label="프로젝트 이름"
              htmlFor="intake-name"
              hint={lengthHint(name, PROJECT_NAME_MAX_CHARS)}
              error={lengthError(name, PROJECT_NAME_MAX_CHARS)}
              errorNotice={lengthNotice("프로젝트 이름")}
              required
              className="mb-6"
            >
              <Input
                id="intake-name"
                value={name}
                onChange={(e) => write({ ...draft, name: e.target.value })}
                invalid={lengthError(name, PROJECT_NAME_MAX_CHARS) !== undefined}
                required
              />
            </Field>
            <div className="grid gap-x-4 sm:grid-cols-2">
              <Field label="템플릿" htmlFor="intake-template" required>
                <Select id="intake-template" value={chosenTemplateId} onChange={(e) => write({ ...draft, templateId: e.target.value })} required>
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="팀" htmlFor="intake-team" required>
                <Select id="intake-team" value={chosenTeamId} onChange={(e) => write({ ...draft, teamId: e.target.value })} required>
                  {teams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            {error && (
              <Alert variant="error" live>
                {error}
              </Alert>
            )}
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
              <Button type="submit" busy={submitting} disabled={isIntakeSubmitBlocked(name, nlRequest)}>
                {submitting ? "제출 중..." : "요청 제출"}
              </Button>
              <p className="text-[13px] text-slate-500 dark:text-slate-400">쓰는 동안 이 브라우저에 자동으로 저장됩니다.</p>
            </div>
          </form>
          <section aria-labelledby="intake-steps">
            <h2 id="intake-steps" className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              제출하면 이렇게 진행됩니다
            </h2>
            <PipelineSteps className="mt-5" />
          </section>
        </div>
      )}
    </div>
  );
}
