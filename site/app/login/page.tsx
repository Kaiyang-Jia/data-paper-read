import type { Metadata } from "next";
import { AuthPageView } from "../components/AuthPageView";

export const metadata: Metadata = {
  title: "登录 · DataPaper",
  description: "登录 DataPaper 科研文献工作台，跨设备同步收藏、笔记与课题。",
};

export default function LoginPage() {
  return <AuthPageView mode="login" />;
}
