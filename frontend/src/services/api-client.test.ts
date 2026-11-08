import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";

import { errorResponse } from "@/test/fixtures";
import { server } from "@/test/server";

import { API_BASE_URL, ApiError, apiRequest, buildUrl, setRefreshHandler, tokenStore } from "./api-client";

afterEach(() => {
  tokenStore.set(null);
  setRefreshHandler(null);
});

describe("buildUrl", () => {
  it("appends only defined, non-empty query parameters", () => {
    expect(buildUrl("/organizations/members", { page: 2, page_size: 20, search: "", status: undefined })).toBe(
      `${API_BASE_URL}/organizations/members?page=2&page_size=20`,
    );
  });

  it("returns the bare path without a query", () => {
    expect(buildUrl("auth/me")).toBe(`${API_BASE_URL}/auth/me`);
  });
});

describe("apiRequest", () => {
  it("sends the bearer token and parses JSON", async () => {
    let seenAuth: string | null = null;
    server.use(
      http.get(`${API_BASE_URL}/auth/me`, ({ request }) => {
        seenAuth = request.headers.get("authorization");
        return HttpResponse.json({ ok: true });
      }),
    );
    tokenStore.set("abc");
    await expect(apiRequest<{ ok: boolean }>("/auth/me")).resolves.toEqual({ ok: true });
    expect(seenAuth).toBe("Bearer abc");
  });

  it("refreshes once and retries on 401", async () => {
    server.use(
      http.get(`${API_BASE_URL}/protected`, ({ request }) =>
        request.headers.get("authorization") === "Bearer fresh"
          ? HttpResponse.json({ data: 42 })
          : errorResponse(401, "token_expired", "Access token has expired"),
      ),
    );
    tokenStore.set("stale");
    const refresh = vi.fn(async () => {
      tokenStore.set("fresh");
      return "fresh";
    });
    setRefreshHandler(refresh);

    await expect(apiRequest<{ data: number }>("/protected")).resolves.toEqual({ data: 42 });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("shares a single in-flight refresh between concurrent requests", async () => {
    server.use(
      http.get(`${API_BASE_URL}/a`, ({ request }) =>
        request.headers.get("authorization") === "Bearer fresh"
          ? HttpResponse.json({ a: 1 })
          : errorResponse(401, "token_expired", "expired"),
      ),
      http.get(`${API_BASE_URL}/b`, ({ request }) =>
        request.headers.get("authorization") === "Bearer fresh"
          ? HttpResponse.json({ b: 2 })
          : errorResponse(401, "token_expired", "expired"),
      ),
    );
    tokenStore.set("stale");
    const refresh = vi.fn(
      () =>
        new Promise<string>((resolve) =>
          setTimeout(() => {
            tokenStore.set("fresh");
            resolve("fresh");
          }, 10),
        ),
    );
    setRefreshHandler(refresh);

    const [a, b] = await Promise.all([apiRequest<{ a: number }>("/a"), apiRequest<{ b: number }>("/b")]);
    expect(a).toEqual({ a: 1 });
    expect(b).toEqual({ b: 2 });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("does not retry when the refresh yields no token", async () => {
    let calls = 0;
    server.use(
      http.get(`${API_BASE_URL}/protected`, () => {
        calls += 1;
        return errorResponse(401, "not_authenticated", "Authentication required");
      }),
    );
    setRefreshHandler(async () => null);

    await expect(apiRequest("/protected")).rejects.toMatchObject({ status: 401, code: "not_authenticated" });
    expect(calls).toBe(1);
  });

  it("wraps the error envelope in ApiError", async () => {
    server.use(
      http.post(`${API_BASE_URL}/organizations`, () =>
        errorResponse(409, "slug_taken", "This slug is already in use", { field: "slug" }),
      ),
    );
    const error = await apiRequest("/organizations", { method: "POST", body: { name: "x" } }).catch((e) => e);
    expect(ApiError.is(error)).toBe(true);
    expect(error).toMatchObject({
      status: 409,
      code: "slug_taken",
      message: "This slug is already in use",
      details: { field: "slug" },
      requestId: "test-request",
    });
  });

  it("returns undefined for 204 responses", async () => {
    server.use(http.delete(`${API_BASE_URL}/organizations/members/1`, () => new HttpResponse(null, { status: 204 })));
    await expect(apiRequest("/organizations/members/1", { method: "DELETE" })).resolves.toBeUndefined();
  });
});
