import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import { API_BASE_URL } from "@/services/api-client";
import { errorResponse, sampleInvitationCreated } from "@/test/fixtures";
import { server } from "@/test/server";
import { renderWithProviders } from "@/test/utils";

import { InviteMemberDialog } from "./invite-member-dialog";

describe("InviteMemberDialog", () => {
  it("validates the e-mail before sending", async () => {
    const user = userEvent.setup();
    renderWithProviders(<InviteMemberDialog />);

    await user.click(screen.getByRole("button", { name: /invite member/i }));
    await user.click(await screen.findByRole("button", { name: /send invitation/i }));

    expect(await screen.findByText("Enter a valid e-mail address")).toBeInTheDocument();
  });

  it("creates an invitation and shows the one-time link", async () => {
    let body: unknown = null;
    server.use(
      http.post(`${API_BASE_URL}/organizations/members`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(sampleInvitationCreated, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(<InviteMemberDialog />);

    await user.click(screen.getByRole("button", { name: /invite member/i }));
    await user.type(await screen.findByLabelText(/e-mail/i), "newhire@example.com");
    await user.click(screen.getByRole("button", { name: /send invitation/i }));

    expect(await screen.findByText("Invitation ready")).toBeInTheDocument();
    expect(screen.getByLabelText("Invitation link")).toHaveValue(sampleInvitationCreated.accept_url);
    expect(body).toEqual({ email: "newhire@example.com", role: "EMPLOYEE" });
  });

  it("shows backend conflicts inline", async () => {
    server.use(
      http.post(`${API_BASE_URL}/organizations/members`, () =>
        errorResponse(409, "already_member", "This person is already a member"),
      ),
    );
    const user = userEvent.setup();
    renderWithProviders(<InviteMemberDialog />);

    await user.click(screen.getByRole("button", { name: /invite member/i }));
    await user.type(await screen.findByLabelText(/e-mail/i), "owner@example.com");
    await user.click(screen.getByRole("button", { name: /send invitation/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent("This person is already a member");
  });
});
