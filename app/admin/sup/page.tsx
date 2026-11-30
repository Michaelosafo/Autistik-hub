import { redirect } from "next/navigation";

/** Keep the short admin URL working by forwarding it to the Super dashboard. */
export default function AdminSuperShortcutPage() {
  redirect("/admin/super");
}
