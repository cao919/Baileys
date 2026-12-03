import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: 'WhatsApp 网关控制台',
    template: '%s | WhatsApp Console',
  },
  description:
    'WhatsApp 多设备网关控制台：扫码配对、消息收发、实时连接状态与日志流。',
  keywords: [
    'WhatsApp',
    'Web Gateway',
    '消息网关',
    '二维码配对',
  ],
  robots: {
    index: true,
    follow: true,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}