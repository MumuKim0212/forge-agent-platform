import { describe, expect, it } from "vitest";

import { NL_REQUEST_MAX_CHARS, PROJECT_NAME_MAX_CHARS, countChars } from "../api/requestLimits";
import {
  EMPTY_DRAFT,
  REQUEST_EXAMPLES,
  draftFrom,
  draftToKeep,
  exampleReplacesOwnWords,
  startedFrom,
} from "./requestDraft";

const [leave, equipment] = REQUEST_EXAMPLES;

describe("what is kept of a draft", () => {
  it("comes back as it was written", () => {
    const draft = { name: "휴가 도구", nlRequest: '첫 줄\n"둘째" 줄 😀', templateId: "t1", teamId: "m2" };
    expect(draftFrom(draftToKeep(draft))).toEqual(draft);
  });

  it("is nothing while nothing is written, whatever is selected", () => {
    expect(draftToKeep({ ...EMPTY_DRAFT, templateId: "t1", teamId: "m2" })).toBeNull();
    expect(draftFrom(null)).toEqual(EMPTY_DRAFT);
  });

  it.each(["not json", "null", "3", '"text"', "[]", '{"name":1,"nlRequest":null}'])(
    "is an empty form when the store holds %s",
    (kept) => {
      expect(draftFrom(kept)).toEqual(EMPTY_DRAFT);
    },
  );
});

describe("starting from an example", () => {
  it("fills in the request and a name, and another example replaces both", () => {
    const first = startedFrom(leave, EMPTY_DRAFT);
    expect(first).toEqual({ ...EMPTY_DRAFT, nlRequest: leave.request, name: leave.projectName });
    expect(exampleReplacesOwnWords(first)).toBe(false);
    expect(startedFrom(equipment, first)).toMatchObject({ nlRequest: equipment.request, name: equipment.projectName });
  });

  it("keeps the person's own name, and asks before it replaces their own words", () => {
    const own = { ...EMPTY_DRAFT, name: "우리 팀 휴가", nlRequest: `${leave.request}\n- 반차는 오전, 오후로 나눠줘.` };
    expect(startedFrom(equipment, own).name).toBe("우리 팀 휴가");
    expect(exampleReplacesOwnWords(own)).toBe(true);
    expect(exampleReplacesOwnWords({ ...EMPTY_DRAFT, nlRequest: "  \n" })).toBe(false);
  });

  it("can be submitted as it is", () => {
    for (const { projectName, request } of REQUEST_EXAMPLES) {
      expect(countChars(projectName)).toBeLessThanOrEqual(PROJECT_NAME_MAX_CHARS);
      expect(countChars(request)).toBeLessThanOrEqual(NL_REQUEST_MAX_CHARS);
    }
  });
});
