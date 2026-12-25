/**
 * A request while it is being written: what is kept of it between visits, and the examples it can start
 * from (ADR 0021: decision logic, so a `node` test reaches it).
 */
export interface RequestDraft {
  name: string;
  nlRequest: string;
  templateId: string;
  teamId: string;
}

export const EMPTY_DRAFT: RequestDraft = { name: "", nlRequest: "", templateId: "", teamId: "" };

/** One per person: on a shared browser, what someone was writing is not shown to the next one. */
export const draftKey = (userId: string) => `forge.requestDraft.${userId}`;

/** `null` when nothing is written: a template or a team alone is not worth bringing back. */
export function draftToKeep(draft: RequestDraft): string | null {
  return draft.name === "" && draft.nlRequest === "" ? null : JSON.stringify(draft);
}

/** What was kept, field by field: the store is the browser's, so it may hold anything. */
export function draftFrom(kept: string | null): RequestDraft {
  let held: unknown = null;
  try {
    held = JSON.parse(kept ?? "null");
  } catch {
    // Not a draft: an empty one, below.
  }
  const text = (field: keyof RequestDraft): string => {
    const value = (Object(held) as Record<string, unknown>)[field];
    return typeof value === "string" ? value : "";
  };
  return { name: text("name"), nlRequest: text("nlRequest"), templateId: text("templateId"), teamId: text("teamId") };
}

export interface RequestExample {
  /** The business task, on the button. */
  task: string;
  projectName: string;
  request: string;
}

/**
 * Each says what is typed in, what is shown and what can be done with it, which is what a good request
 * says. None asks for what a generated service does not have: a sign-in, mail, or a file upload.
 */
export const REQUEST_EXAMPLES: readonly RequestExample[] = [
  {
    task: "휴가 신청",
    projectName: "휴가 신청 도구",
    request: `팀원들이 휴가를 신청하고 승인 현황을 볼 수 있는 도구를 만들어줘.
- 신청할 때 이름, 휴가 종류(연차·반차·병가), 시작일, 종료일, 사유를 입력하게 해줘.
- 신청마다 승인이나 반려로 표시할 수 있어야 하고, 반려할 때는 이유도 적어야 해.
- 목록은 시작일 순으로 보여주고, 상태(대기·승인·반려)별로 골라 볼 수 있게 해줘.`,
  },
  {
    task: "비품 대여",
    projectName: "비품 대여 장부",
    request: `노트북이나 빔프로젝터 같은 공용 비품을 누가 빌려 갔는지 기록하는 도구를 만들어줘.
- 비품마다 이름, 관리 번호, 보관 위치를 등록할 수 있게 해줘.
- 빌릴 때 빌리는 사람과 반납 예정일을 입력하고, 돌려받으면 반납으로 표시할 수 있어야 해.
- 빌려 간 비품만 모아서 보여주고, 반납 예정일이 지난 비품은 눈에 띄게 해줘.`,
  },
  {
    task: "회의실 예약",
    projectName: "회의실 예약",
    request: `회의실 예약이 겹치지 않게 관리하는 도구를 만들어줘.
- 회의실 이름은 우리가 직접 등록할 수 있게 해줘.
- 예약할 때 회의실, 날짜, 시작 시간, 종료 시간, 예약자, 용도를 입력하게 해줘.
- 같은 회의실에 시간이 겹치는 예약은 받지 말고, 어떤 예약과 겹치는지 알려줘.
- 날짜를 고르면 그날의 예약을 회의실별로 보여줘.`,
  },
  {
    task: "설문조사",
    projectName: "팀 설문조사",
    request: `교육이나 행사가 끝난 뒤에 의견을 모으는 설문 도구를 만들어줘.
- 설문마다 제목과 질문을 등록하고, 질문은 객관식과 주관식 중에서 고르게 해줘.
- 응답하는 사람의 이름은 묻지 마.
- 결과 화면에서 객관식은 보기별 응답 수를, 주관식은 답변 목록을 보여줘.`,
  },
  {
    task: "문의 접수",
    projectName: "사내 문의 접수",
    request: `총무팀에 들어오는 문의를 한곳에서 접수하고 처리 상태를 보는 도구를 만들어줘.
- 문의할 때 이름, 분류(장비·계정·시설·기타), 내용을 입력하게 해줘.
- 문의마다 담당자를 정하고 상태(접수·처리 중·완료)를 바꿀 수 있게 해줘.
- 끝나지 않은 문의를 먼저 보여주고, 분류와 상태별로 골라 볼 수 있게 해줘.`,
  },
];

/** Whether starting from an example would lose something the person wrote: then they are asked first. */
export function exampleReplacesOwnWords({ nlRequest }: RequestDraft): boolean {
  return nlRequest.trim() !== "" && !REQUEST_EXAMPLES.some((e) => e.request === nlRequest);
}

/** The draft started from an example. A project name of the person's own stays. */
export function startedFrom(example: RequestExample, draft: RequestDraft): RequestDraft {
  const { name } = draft;
  const ownName = name.trim() !== "" && !REQUEST_EXAMPLES.some((e) => e.projectName === name);
  return { ...draft, nlRequest: example.request, name: ownName ? name : example.projectName };
}
