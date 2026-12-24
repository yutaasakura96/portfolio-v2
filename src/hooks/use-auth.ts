"use client";

import { apiClient } from "@/lib/api-client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useCallback } from "react";

export function useAuth() {
  const router = useRouter();
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ["auth", "me"],
    queryFn: () => apiClient.getMe(),
    retry: false,
    staleTime: 5 * 60 * 1000,
  });

  const signIn = useCallback(() => {
    // Server route: sets the httpOnly OAuth state cookie, then redirects to Cognito.
    // Needs a full navigation; the client router cannot follow an off-site redirect.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/api/auth/login");
  }, []);

  const signOut = useCallback(async () => {
    const { data } = await apiClient.signOut();
    queryClient.clear();
    if (data.logoutUrl) {
      // Full navigation: ends the Cognito session too, then returns to the home page.
      window.location.assign(data.logoutUrl);
      return;
    }
    router.push("/admin/login");
  }, [queryClient, router]);

  return {
    user: data?.data ?? null,
    isLoading,
    isAuthenticated: !!data?.data,
    signIn,
    signOut,
  };
}
