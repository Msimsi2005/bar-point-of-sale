import { fireEvent, render, screen } from "@testing-library/react";
import { TillErrorBoundary, TillPhoto } from "./Feedback";

function Boom(): never {
  throw new Error("eyJhbGciOiJIUzI1NiJ9.payload.signature");
}

describe("till error boundary and pictures", () => {
  it("shows a reload message instead of a token", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    render(<TillErrorBoundary><Boom /></TillErrorBoundary>);
    expect(screen.getByText("The till needs a reload")).toBeInTheDocument();
    expect(screen.queryByText(/eyJ/)).not.toBeInTheDocument();
  });

  it("keeps the frame when a picture fails", () => {
    const view = render(<TillPhoto src="missing.png" className="h-28 w-full" />);
    fireEvent.error(view.container.querySelector("img") as HTMLImageElement);
    expect(screen.getByRole("img", { name: "Picture unavailable" })).toBeInTheDocument();
  });
});
