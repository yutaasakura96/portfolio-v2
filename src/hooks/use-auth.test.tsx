import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { signOutMock, pushMock } = vi.hoisted(() => ({ signOutMock: vi.fn(), pushMock: vi.fn() }));

vi.mock("@/lib/api-client", () => ({
  apiClient: { signOut: signOutMock, getMe: async () => ({ data: null }) },
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: pushMock }) }));

import { useAuth } from "./use-auth";

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
}

const assignMock = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("location", { assign: assignMock });
});
afterEach(() => vi.unstubAllGlobals());

describe("useAuth signOut", () => {
  it("should send the browser to Cognito to end its session", async () => {
    signOutMock.mockResolvedValue({ data: { logoutUrl: "https://auth.example.com/logout" } });
    const { result } = renderHook(() => useAuth(), { wrapper });
    await act(() => result.current.signOut());
    expect(assignMock).toHaveBeenCalledWith("https://auth.example.com/logout");
    expect(pushMock).not.toHaveBeenCalled();
  });

  it("should fall back to the login page when there is no logout URL", async () => {
    signOutMock.mockResolvedValue({ data: { logoutUrl: null } });
    const { result } = renderHook(() => useAuth(), { wrapper });
    await act(() => result.current.signOut());
    expect(pushMock).toHaveBeenCalledWith("/admin/login");
    expect(assignMock).not.toHaveBeenCalled();
  });
});
