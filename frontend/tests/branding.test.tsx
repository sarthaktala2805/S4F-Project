import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import HomePage from "@/app/page";
import Navbar from "@/components/Navbar";

afterEach(() => {
  cleanup();
});

describe("VoltPath branding and navigation", () => {
  it("Navbar renders VoltPath branding and official emblem without VoltPath AI", () => {
    render(<Navbar />);

    const emblem = screen.getByRole("img", { name: /voltpath/i });
    expect(emblem).toHaveAttribute("src", "/VoltPath_Neon_Emblem.png");
    expect(screen.getByText("VoltPath")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Navigate" })).toHaveAttribute(
      "href",
      "/navigate"
    );
    expect(document.body.textContent ?? "").not.toMatch(/VoltPath\s+AI/i);
  });

  it("Navbar mobile menu toggles navigation state cleanly", () => {
    render(<Navbar />);

    const toggleButton = screen.getByRole("button", {
      name: /toggle navigation menu/i,
    });

    expect(toggleButton).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByTestId("mobile-navigation-menu")).not.toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "EV Explorer" })).toHaveLength(1);

    fireEvent.click(toggleButton);

    expect(toggleButton).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByTestId("mobile-navigation-menu")).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "EV Explorer" })).toHaveLength(2);

    fireEvent.click(toggleButton);

    expect(toggleButton).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByTestId("mobile-navigation-menu")).not.toBeInTheDocument();
  });

  it("HomePage renders core VoltPath pillars and emblem without VoltPath AI", () => {
    render(<HomePage />);

    const heading = screen.getByRole("heading", { level: 1, name: /voltpath/i });
    expect(heading).toHaveTextContent("VoltPath");

    const emblem = screen.getByRole("img", { name: /voltpath/i });
    expect(emblem).toHaveAttribute("src", "/VoltPath_Neon_Emblem.png");

    expect(
      screen.getByRole("heading", {
        level: 2,
        name: /global ev provenance across 8 categories/i,
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: /physics vs\. real-data ml energy estimation/i,
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: /india static charger discovery & 2d\/3d navigation/i,
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /launch 2d\/3d smart navigation/i })
    ).toHaveAttribute("href", "/navigate");
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: /sdg 17 collaboration hub/i,
      })
    ).toBeInTheDocument();

    expect(document.body.textContent ?? "").not.toMatch(/VoltPath\s+AI/i);
  });
});
