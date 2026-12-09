import { requireUser } from "@/server/auth";
import { handle, ok } from "@/server/api";
import { syncAllAccounts } from "@/server/accounts";

export async function POST() {
  return handle(async () => {
    const user = await requireUser();
    const accounts = await syncAllAccounts(user.id);
    return ok({ accounts });
  });
}
