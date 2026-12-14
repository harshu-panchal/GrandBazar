// A table that scrolls inside the page needs [data-lenis-prevent], or Lenis
// scrolls the page instead of the rows. That attribute also kills the
// browser's scroll chaining, so at the end of the table the wheel does
// nothing. Dropping it at the boundary hands that one event back to Lenis.
//
// LenisScroll's `prevent` reads the attribute per event, and React's
// delegated handler runs before Lenis's window listener, so toggling it here
// takes effect for the very event being toggled on.
export function chainWheelToPage(e) {
  const el = e.currentTarget;
  const atEnd =
    e.deltaY > 0
      ? Math.ceil(el.scrollTop + el.clientHeight) >= el.scrollHeight
      : el.scrollTop <= 0;
  el.toggleAttribute("data-lenis-prevent", !atEnd);
}
