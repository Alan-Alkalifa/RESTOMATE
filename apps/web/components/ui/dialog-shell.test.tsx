// @vitest-environment jsdom
import { forwardRef, useState, type ComponentProps } from "react";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Motion decides when an animation "completes", and jsdom has no animation. So `m.dialog` is a plain
 * <dialog> that hands its `onAnimationComplete` to the test, which then reports the exit at the
 * moment it chooses: the timing that BUG-013 depends on.
 */
const motion = vi.hoisted(() => ({
  completes: [] as Array<(definition: string) => void>,
}));
vi.mock("motion/react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("motion/react")>();
  const Dialog = forwardRef<HTMLDialogElement, ComponentProps<"dialog"> & Record<string, unknown>>(
    function Dialog(props, ref) {
      const { initial, animate, variants, onAnimationComplete, ...rest } = props;
      (void initial, animate, variants);
      motion.completes.push(onAnimationComplete as (definition: string) => void);
      return <dialog ref={ref} {...rest} />;
    },
  );
  // `m` is a Proxy that makes `m.button`, `m.div`... on demand: only `m.dialog` is replaced.
  const m = new Proxy(actual.m, {
    get: (target, key, receiver) =>
      key === "dialog" ? Dialog : Reflect.get(target, key, receiver),
  });
  return { ...actual, m };
});

import { Modal } from "./modal";

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  };
});
beforeEach(() => {
  motion.completes.length = 0;
});

function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>opener</button>
      <Modal open={open} onClose={() => setOpen(false)} title="Title" closeLabel="Close">
        <p>body</p>
      </Modal>
    </>
  );
}

describe("DialogShell exit that reports after the dialog was opened (BUG-013)", () => {
  it("ignores the mount animation's exit when a click opened the dialog first", async () => {
    const { container } = render(<Harness />);
    const dialog = container.querySelector("dialog")!;
    const staleComplete = motion.completes[0]!; // from the closed mount render
    await userEvent.click(screen.getByText("opener"));
    expect(dialog.hasAttribute("open")).toBe(true);

    // The exit from mount reports back now, from the render that started it and from the latest one.
    act(() => {
      staleComplete("out");
      motion.completes.at(-1)!("out");
    });
    expect(dialog.hasAttribute("open")).toBe(true);
    expect(screen.getByText("body")).toBeTruthy();
  });

  it("still closes when the exit runs after the dialog was closed", async () => {
    const { container } = render(<Harness />);
    const dialog = container.querySelector("dialog")!;
    await userEvent.click(screen.getByText("opener"));
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    act(() => motion.completes.at(-1)!("out"));
    expect(dialog.hasAttribute("open")).toBe(false);
  });

  it("can be opened again after the stale exit", async () => {
    const { container } = render(<Harness />);
    await userEvent.click(screen.getByText("opener"));
    act(() => motion.completes.at(-1)!("out"));
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    act(() => motion.completes.at(-1)!("out"));
    await userEvent.click(screen.getByText("opener"));
    expect(container.querySelector("dialog")!.hasAttribute("open")).toBe(true);
  });
});
