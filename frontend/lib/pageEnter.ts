/** Lets the page that is seen now come in lightly (`m-enter` in globals.css, on phones only). */
export function enterAgain(root: ParentNode | null): void {
  for (const page of root?.querySelectorAll<HTMLElement>("[data-enter],.m-enter") ?? []) {
    if (page.offsetParent === null) continue;
    page.dataset.enter = "";
    page.classList.remove("m-enter");
    void page.offsetWidth;
    page.classList.add("m-enter");
  }
}
