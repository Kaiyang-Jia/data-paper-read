import type { Metadata } from "next";
import { AuthPageView } from "../components/AuthPageView";

export const metadata: Metadata = {
  title: "找回密码 · DataPaper",
  description: "通过邮箱验证码重置 DataPaper 账号密码。",
};

export default function ForgotPasswordPage() {
  return <AuthPageView mode="forgot" />;
}
