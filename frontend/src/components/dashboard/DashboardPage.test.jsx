import React from "react";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import DashboardPage from "./DashboardPage";

jest.mock("../../context/AuthContext", () => ({
  useAuth: () => ({ token: "token-de-teste" }),
}));

const DATA = {
  submitted: 9,
  approved: 4,
  rejected: 2,
  lead_time: 16,
  cycle_time: null,
  requests_chart: [{ label: "06/12", value: 9 }],
  releases: [
    {
      id: 1,
      name: "Release 1",
      version: "v1.0",
      status: "released",
      features: 2,
      progress: 100,
    },
  ],
  workload: [{ id: 1, name: "Team A", value: null }],
};

beforeEach(() => {
  global.fetch = jest
    .fn()
    .mockResolvedValue({ ok: true, json: async () => DATA });
});

test("mostra os números que vêm da API", async () => {
  render(<DashboardPage />);

  expect(await screen.findByText("16 d")).toBeInTheDocument();
  expect(screen.getByText("Team A")).toBeInTheDocument();
  expect(screen.getByText("No sprint")).toBeInTheDocument();
  expect(screen.getByText("Release 1")).toBeInTheDocument();
  expect(screen.getByText("—")).toBeInTheDocument(); // sem cycle time
});

test("volta a pedir os dados quando se muda o período", async () => {
  render(<DashboardPage />);
  await screen.findByText("16 d");

  fireEvent.click(screen.getByRole("button", { name: "7 days" }));

  await waitFor(() =>
    expect(global.fetch).toHaveBeenLastCalledWith(
      expect.stringContaining("period=7&product=all"),
      expect.anything(),
    ),
  );
});

test("mostra um erro se o backend falhar", async () => {
  global.fetch.mockResolvedValue({ ok: false });
  render(<DashboardPage />);

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Não foi possível carregar",
  );
});
