// The single seam between the workspace hooks and the AuthProvider.
import { useSession } from "@/auth/AuthProvider";

export interface WorkspaceUser {
  id: string;
  email: string;
  name: string | null;
  locale: "es" | "en" | "pt";
  image: string | null;
}

/** The signed-in user (or null) and whether the boot session check is still
 *  running. `status` is the session-store field: "loading" | "anon" | "authed". */
export function useWorkspaceUser(): { user: WorkspaceUser | null; pending: boolean } {
  const { user: u, status } = useSession();
  const user: WorkspaceUser | null =
    status === "authed" && u
      ? {
          id: u.id,
          email: u.email,
          name: u.name.trim() ? u.name : null,
          locale: u.locale,
          image: u.image,
        }
      : null;
  return { user, pending: status === "loading" };
}
