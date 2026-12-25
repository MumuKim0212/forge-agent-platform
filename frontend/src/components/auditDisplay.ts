/**
 * The words for an audit entry on a project's timeline. The keys are the backend's action names
 * (`write_audit_log`) for a project or one of its deployments. An action this build has never heard
 * of is shown as it came: a record is never dropped or guessed at.
 */
const ACTION_LABELS: Record<string, string> = {
  "deployment.confirmed": "배포 확정",
  "deployment.merged": "변경 병합",
  "deployment.started": "배포 시작",
  "deployment.service_env_issued": "서비스 환경 발급",
  "deployment.service_env_upgraded": "서비스 환경 갱신",
  "deployment.activated": "서비스 활성화",
  "deployment.superseded": "다른 배포로 대체",
  "deployment.failed": "배포 실패",
  "deployment.stopped": "서비스 중지",
  "deployment.rollback_requested": "롤백 요청",
  "deployment.container_removal_failed": "컨테이너 제거 실패",
  "change_request.submitted": "변경 요청 접수",
  "project.created": "프로젝트 생성",
  "project.status_changed": "프로젝트 상태 변경",
  "project.idle_flagged": "장기 미사용으로 표시",
  "project.archived": "프로젝트 보관",
  "project.unarchived": "보관 해제",
  "project.deprovisioned": "프로젝트 데이터 삭제",
  "preview.stopped_disk_limit": "프리뷰 중지 (디스크 한도 초과)",
  "preview.stopped_disk_unreadable": "프리뷰 중지 (디스크 사용량 확인 불가)",
  "reconciler.restored": "서비스 Redis 복구",
  "service_health.unhealthy": "서비스 응답 이상",
  "service_health.recovered": "서비스 응답 회복",
};

export function auditActionLabel(action: string): string {
  return Object.prototype.hasOwnProperty.call(ACTION_LABELS, action) ? ACTION_LABELS[action] : action;
}
