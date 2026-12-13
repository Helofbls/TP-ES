import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import NotificationsPage from "./NotificationsPage";
import { useAuth } from "../../context/AuthContext";

jest.mock("../../context/AuthContext", () => ({
    useAuth: jest.fn(),
}));

global.fetch = jest.fn();

const MOCK_NOTIFICATIONS = [
  {
    id: 1,
    kind: "mention",
    text: "Diogo Ferreira mencionou-te em Dark mode",
    feature_request: 10,
    team: null,
    is_read: false,
    created_at: new Date(Date.now() - 5 * 60000).toISOString(),
  },
  {
    id: 2,
    kind: "status",
    text: "Slack integration mudou para Approved",
    feature_request: 11,
    team: null,
    is_read: false,
    created_at: new Date(Date.now() - 2 * 3600000).toISOString(),
  },
  {
    id: 3,
    kind: "comment",
    text: "Novo comentário na equipa Core Team",
    feature_request: null,
    team: 4,
    is_read: true,
    created_at: new Date(Date.now() - 24 * 3600000).toISOString(),
  },
];

const MOCK_PREFERENCES = {
  email_enabled: true,
  notify_mentions: true,
  notify_status: true,
  weekly_digest: false,
};

describe("Testes do Ecrã NotificationsPage", () => {
  beforeEach(() => {
    fetch.mockReset();
    useAuth.mockReturnValue({
      token: "fake-jwt-token",
      user: { full_name: "Carla Matos", role: "customer", is_admin: false },
    });

    fetch.mockImplementation((url, options = {}) => {
      if (
        url.endsWith("/notifications/") &&
        (!options.method || options.method === "GET")
      ) {
        return Promise.resolve({
          ok: true,
          json: async () => MOCK_NOTIFICATIONS,
        });
      }
      if (
        url.endsWith("/notification-preferences/") &&
        (!options.method || options.method === "GET")
      ) {
        return Promise.resolve({
          ok: true,
          json: async () => MOCK_PREFERENCES,
        });
      }
      return Promise.resolve({
        ok: true,
        json: async () => ({}),
      });
    });
  });

  test("Cenário 1: Lista as notificações e permite filtrar pelos separadores", async () => {
    render(
      <NotificationsPage onOpenRequest={jest.fn()} onOpenTeam={jest.fn()} />,
    );

    expect(
      await screen.findByText("Diogo Ferreira mencionou-te em Dark mode"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Slack integration mudou para Approved"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Novo comentário na equipa Core Team"),
    ).toBeInTheDocument();
    expect(screen.getByTestId("unread-count")).toHaveTextContent("2 unread");

    fireEvent.click(screen.getByRole("tab", { name: "Mentions" }));

    expect(
      screen.getByText("Diogo Ferreira mencionou-te em Dark mode"),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Slack integration mudou para Approved"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText("Novo comentário na equipa Core Team"),
    ).not.toBeInTheDocument();
  });

  test("Cenário 2: Ao clicar numa notificação abre o detalhe e marca como lida", async () => {
    const onOpenRequestMock = jest.fn();
    render(
      <NotificationsPage
        onOpenRequest={onOpenRequestMock}
        onOpenTeam={jest.fn()}
      />,
    );

    const item = await screen.findByText(
      "Diogo Ferreira mencionou-te em Dark mode",
    );
    fireEvent.click(item);

    expect(onOpenRequestMock).toHaveBeenCalledWith(10);
    expect(screen.getByTestId("unread-count")).toHaveTextContent("1 unread");

    await waitFor(() => {
      expect(fetch).toHaveBeenCalledWith(
        "http://localhost:8000/api/notifications/1/read/",
        expect.objectContaining({ method: "POST" }),
      );
    });
  });

  test("Cenário 3: Permite marcar todas as notificações como lidas", async () => {
    render(
      <NotificationsPage onOpenRequest={jest.fn()} onOpenTeam={jest.fn()} />,
    );

    await screen.findByText("Diogo Ferreira mencionou-te em Dark mode");
    const markAllBtn = screen.getByRole("button", {
      name: /Mark all as read/i,
    });

    fireEvent.click(markAllBtn);

    expect(screen.getByTestId("unread-count")).toHaveTextContent("0 unread");
    expect(markAllBtn).toBeDisabled();

    await waitFor(() => {
      expect(fetch).toHaveBeenCalledWith(
        "http://localhost:8000/api/notifications/mark-all-read/",
        expect.objectContaining({ method: "POST" }),
      );
    });
  });

  test("Cenário 4: Atualiza as preferências de notificação ao alternar um switch", async () => {
    render(
      <NotificationsPage onOpenRequest={jest.fn()} onOpenTeam={jest.fn()} />,
    );

    const emailSwitch = await screen.findByRole("switch", {
      name: /Email notifications/i,
    });
    expect(emailSwitch).toHaveAttribute("aria-checked", "true");

    fireEvent.click(emailSwitch);

    expect(emailSwitch).toHaveAttribute("aria-checked", "false");
    expect(screen.getByText(/Email is off/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(fetch).toHaveBeenCalledWith(
        "http://localhost:8000/api/notification-preferences/",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ email_enabled: false }),
        }),
      );
    });
  });
});
