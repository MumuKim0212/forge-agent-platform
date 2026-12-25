// @vitest-environment jsdom
/**
 * ADR 0021 §Amendment 2026-08-30: the theme control by its role and name, and what choosing does to the
 * document, now and when a page opens. Which rules the attribute turns on is `styles/app.css`, which jsdom
 * does not apply.
 */
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it } from "vitest";

import indexHtml from "../../index.html?raw";
import { ThemeSelect } from "./ThemeSelect";

const control = () => screen.getByRole("combobox", { name: "화면 테마" });
const onDocument = () => document.documentElement.dataset.theme;

/** A new page: nothing on the document but what the script in `index.html` puts there. */
function openPage() {
  cleanup();
  delete document.documentElement.dataset.theme;
  const script = new DOMParser().parseFromString(indexHtml, "text/html").querySelector("head script:not([src])");
  new Function(script!.textContent!)();
  render(<ThemeSelect />);
}

afterEach(() => {
  delete document.documentElement.dataset.theme;
});

it("shows the chosen theme at once and on the next page, and gives the choice back to the system", async () => {
  openPage();
  expect(control()).toHaveDisplayValue("시스템 테마");

  await userEvent.selectOptions(control(), "다크 테마");
  expect(onDocument()).toBe("dark");

  openPage();
  expect(onDocument()).toBe("dark");
  expect(control()).toHaveDisplayValue("다크 테마");

  await userEvent.selectOptions(control(), "시스템 테마");
  expect(onDocument()).toBeUndefined();

  openPage();
  expect(onDocument()).toBeUndefined();
});

it("follows the system when what was kept is not a theme", () => {
  localStorage.setItem("forge.theme", "sepia");
  openPage();
  expect(onDocument()).toBeUndefined();
  expect(control()).toHaveDisplayValue("시스템 테마");
});
