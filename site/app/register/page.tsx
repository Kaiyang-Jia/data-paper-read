import type { Metadata } from "next";
import { AuthPageView } from "../components/AuthPageView";

export const metadata: Metadata = {
  title: "注册账号 · DataPaper",
  description: "创建 DataPaper 账号，开启云端文献库与科研课题管理。",
};

export default function RegisterPage() {
  return <AuthPageView mode="register" />;
}
