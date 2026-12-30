import { redirect } from "next/navigation";

export default function AccountSessionsRedirectPage(): never {
  redirect("/settings/security");
}