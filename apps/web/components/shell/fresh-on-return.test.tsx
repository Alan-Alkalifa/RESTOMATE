// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Activity, StrictMode, useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => nav }));

import { FreshOnReturn } from "./fresh-on-return";

function Price({ saved }: { saved: string }) {
  const [value, setValue] = useState(saved);
  return <input aria-label="price" value={value} onChange={(e) => setValue(e.target.value)} />;
}

/** The page as Next keeps it: hidden while another route shows, and re-read by `refresh`. */
function Page() {
  const [shown, setShown] = useState(true);
  const [saved, setSaved] = useState("10000");
  nav.refresh.mockImplementation(() => setSaved("55000"));
  return (
    <>
      <button onClick={() => setShown((s) => !s)}>navigate</button>
      <Activity mode={shown ? "visible" : "hidden"}>
        <FreshOnReturn fallback={<p>loading</p>}>
          <Price key={saved} saved={saved} />
        </FreshOnReturn>
      </Activity>
    </>
  );
}

const price = () => screen.getByLabelText("price") as HTMLInputElement;
const navigate = () => userEvent.click(screen.getByRole("button", { name: "navigate" }));

beforeEach(() => vi.clearAllMocks());

describe("a form on a later visit (BUG-022)", () => {
  it("reads the page again and shows what the server has now", async () => {
    render(<Page />);
    expect(price().value).toBe("10000");
    await navigate();
    await navigate();
    await waitFor(() => expect(price().value).toBe("55000"));
    expect(nav.refresh).toHaveBeenCalledTimes(1);
  });

  it("drops what was typed and left unsaved", async () => {
    render(<Page />);
    await userEvent.type(price(), "9");
    await navigate();
    await navigate();
    await waitFor(() => expect(price().value).toBe("55000"));
  });

  it("does not take React's double run in development for a return", async () => {
    render(
      <StrictMode>
        <Page />
      </StrictMode>,
    );
    const first = price();
    await Promise.resolve();
    expect(nav.refresh).not.toHaveBeenCalled();
    expect(price()).toBe(first);
  });
});
