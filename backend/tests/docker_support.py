"""Shared by the tests that use a real Docker Engine."""

from docker.types import LogConfig

# For a `containers.run(...)` whose output the test reads. docker-py returns None instead of the
# output under a log driver it cannot read back, and the host's default can be one (`local`).
READABLE_LOG = LogConfig(type="json-file")
