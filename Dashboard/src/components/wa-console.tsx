'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  AlertCircle,
  ChevronDown,
  History,
  Loader2,
  MessageSquareText,
  Phone,
  Power,
  QrCode,
  Radio,
  RefreshCw,
  RotateCcw,
  ScanLine,
  Send,
  Terminal,
  UsersRound,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Switch } from '@/components/ui/switch';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';

export interface LogEntry {
  ts: number;
  level: 'info' | 'success' | 'warn' | 'error';
  text: string;
}

export interface ChatMessage {
  ts: number;
  fromMe: boolean;
  jid: string;
  pushName?: string;
  text: string;
}

export interface ContactOption {
  jid: string;
  name: string;
  phone: string;
}

export interface ChatOption {
  jid: string;
  name: string;
  phone: string;
  isGroup: boolean;
  unreadCount: number;
  lastMessageAt: number;
}

export interface SessionSnapshot {
  state:
    | 'idle'
    | 'starting'
    | 'connecting'
    | 'qr-required'
    | 'connected'
    | 'error';
  connected: boolean;
  phone?: string | null;
  qr?: string | null;
  qrKey?: number;
  error?: string | null;
  logs: LogEntry[];
  messages: ChatMessage[];
  contacts: ContactOption[];
  chats: ChatOption[];
  fullHistory: boolean;
  historyProgress: number | null;
  updatedAt: number;
}

const STATE_LABEL: Record<SessionSnapshot['state'], string> = {
  idle: '未连接',
  starting: '初始化中',
  connecting: '连接中',
  'qr-required': '待扫码配对',
  connected: '已连接',
  error: '连接异常',
};

const LEVEL_COLOR: Record<LogEntry['level'], string> = {
  info: 'text-[#8fa3b5]',
  success: 'text-[#34D399]',
  warn: 'text-[#F59E0B]',
  error: 'text-[#F87171]',
};

function fmtTime(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${String(d.getMilliseconds()).padStart(3, '0')}`;
}

function shortJid(jid: string): string {
  return jid.replace(/@s\.whatsapp\.net$/, '').replace(/:.*/, '');
}

export function WaConsole() {
  const [snap, setSnap] = useState<SessionSnapshot | null>(null);
  const [busy, setBusy] = useState(false);

  const [number, setNumber] = useState('');
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [chatSearch, setChatSearch] = useState('');
  const [selectedChatJid, setSelectedChatJid] = useState<string | null>(null);
  const [historySwitching, setHistorySwitching] = useState(false);

  const contacts = useMemo(() => snap?.contacts ?? [], [snap?.contacts]);
  const selectedContact = useMemo(
    () => contacts.find((item) => (item.phone || item.jid) === number.trim()),
    [contacts, number],
  );
  const chats = useMemo(() => snap?.chats ?? [], [snap?.chats]);
  const filteredChats = useMemo(() => {
    const keyword = chatSearch.trim().toLowerCase();
    if (!keyword) return chats;
    return chats.filter((chat) =>
      [chat.name, chat.phone, chat.jid].some((field) =>
        field.toLowerCase().includes(keyword),
      ),
    );
  }, [chats, chatSearch]);
  const lastByChat = useMemo(() => {
    const map = new Map<string, string>();
    for (const msg of snap?.messages ?? []) {
      map.set(msg.jid, msg.text);
    }
    return map;
  }, [snap?.messages]);
  const visibleMessages = useMemo(() => {
    const all = snap?.messages ?? [];
    return selectedChatJid ? all.filter((msg) => msg.jid === selectedChatJid) : all;
  }, [snap?.messages, selectedChatJid]);

  const sseAliveRef = useRef(false);

  /* ---------- 会话实时订阅：EventSource + 轮询兜底 ---------- */
  useEffect(() => {
    let disposed = false;

    // 进入页面自动开启（或恢复）会话，沿用上次的历史同步选择
    const fullHistory = window.localStorage.getItem('wa-full-history') === '1';
    fetch('/api/session/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fullHistory }),
    }).catch(() => {
      /* SSE 兜底轮询会重试 */
    });

    const es = new EventSource('/api/session/stream');
    es.onmessage = (event: MessageEvent<string>) => {
      sseAliveRef.current = true;
      if (disposed) return;
      try {
        const data = JSON.parse(event.data) as { type: string } & SessionSnapshot;
        if (data.type === 'snapshot') {
          setSnap(data);
        }
      } catch {
        /* 忽略坏帧 */
      }
    };
    es.onerror = () => {
      sseAliveRef.current = false;
    };

    // 轮询兜底：仅当 SSE 短时间未收到数据时启用
    let failedPolls = 0;
    const poll = setInterval(() => {
      if (sseAliveRef.current || disposed) return;
      failedPolls += 1;
      if (failedPolls < 2) return;
      fetch('/api/session/status')
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { ok?: boolean } & SessionSnapshot | null) => {
          if (data && data.ok) {
            failedPolls = 0;
            sseAliveRef.current = true;
            setSnap(data);
          }
        })
        .catch(() => {
          /* 网络抖动，下一轮再试 */
        });
    }, 3000);

    return () => {
      disposed = true;
      es.close();
      clearInterval(poll);
    };
  }, []);

  /* ---------- 会话操作 ---------- */
  const runAction = useCallback(
    async (action: 'start' | 'stop' | 'reset') => {
      setBusy(true);
      try {
        const res = await fetch(`/api/session/${action}`, { method: 'POST' });
        const data = (await res.json()) as { ok?: boolean } & SessionSnapshot;
        if (data && data.ok) {
          setSnap(data);
          setFormError(null);
        } else if (data && 'error' in data) {
          setFormError(
            (data as { error?: string }).error ?? '操作失败，请重试',
          );
        }
      } catch {
        setFormError('网络异常，操作未完成');
      } finally {
        setBusy(false);
      }
    },
    [],
  );

  /* ---------- 历史同步设置 ---------- */
  const toggleHistory = useCallback(async (fullHistory: boolean) => {
    setHistorySwitching(true);
    try {
      window.localStorage.setItem('wa-full-history', fullHistory ? '1' : '0');
      const res = await fetch('/api/session/history', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullHistory }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string } & SessionSnapshot;
      if (data.ok) {
        setSnap(data);
        setFormError(null);
      } else {
        setFormError(data.error ?? '历史同步设置失败');
      }
    } catch {
      setFormError('网络异常，设置未完成');
    } finally {
      setHistorySwitching(false);
    }
  }, []);

  /* ---------- 发送消息 ---------- */
  const handleSend = useCallback(
    async (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (!number.trim() || !text.trim() || sending || !snap?.connected) return;
      setSending(true);
      setFormError(null);
      try {
        const res = await fetch('/api/message/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ number, text }),
        });
        const data = (await res.json()) as { ok?: boolean; error?: string };
        if (data.ok) {
          setText('');
          setCopied(false);
        } else {
          setFormError(data.error ?? '发送失败');
        }
      } catch {
        setFormError('网络异常，发送未完成');
      } finally {
        setSending(false);
      }
    },
    [number, text, sending, snap?.connected],
  );

  const copyPhone = useCallback(() => {
    if (!snap?.phone) return;
    void navigator.clipboard?.writeText(snap.phone).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }, [snap?.phone]);

  /* ---------- 日志自动滚动 ---------- */
  const logRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = logRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [snap?.logs.length]);

  const messageRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = messageRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [visibleMessages.length]);

  const state = snap?.state ?? 'idle';
  const connected = snap?.connected ?? false;
  const stateBadgeClass = useMemo(() => {
    switch (state) {
      case 'connected':
        return 'border-[#34D399]/30 bg-[#34D399]/10 text-[#34D399]';
      case 'qr-required':
        return 'border-[#F59E0B]/30 bg-[#F59E0B]/10 text-[#F59E0B]';
      case 'error':
        return 'border-[#F87171]/30 bg-[#F87171]/10 text-[#F87171]';
      case 'idle':
        return 'border-[#7D8B99]/30 bg-[#7D8B99]/10 text-[#7D8B99]';
      default:
        return 'border-[#60A5FA]/30 bg-[#60A5FA]/10 text-[#60A5FA]';
    }
  }, [state]);

  const showQr = state === 'qr-required' && Boolean(snap?.qr);

  return (
    <div className="signal-grid min-h-screen bg-background text-foreground">
      <div className="mx-auto max-w-[1440px] px-4 pb-12 pt-6">
        {/* ============ 顶部品牌栏 ============ */}
        <header className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-border/70 pb-5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-sm border border-[#34D399]/40 bg-[#34D399]/10 text-[#34D399]">
              <Radio size={20} strokeWidth={1.8} />
            </div>
            <div>
              <h1 className="font-mono text-lg font-semibold tracking-tight text-foreground">
                WhatsApp 网关控制台
              </h1>
              <p className="text-xs text-muted-foreground">
                扫码配对 · 消息收发 · 实时信令
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Badge
              variant="outline"
              className={`h-7 gap-2 border px-3 font-mono text-xs ${stateBadgeClass}`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  connected
                    ? 'led-blink bg-[#34D399]'
                    : state === 'qr-required'
                      ? 'led-blink bg-[#F59E0B]'
                      : state === 'error'
                        ? 'bg-[#F87171]'
                        : 'bg-[#7D8B99]'
                }`}
              />
              {STATE_LABEL[state]}
            </Badge>
            <Button
              variant="outline"
              size="sm"
              className="h-7 gap-1.5 border-border/70 font-mono text-xs text-muted-foreground"
              onClick={() => void runAction('reset')}
              disabled={busy}
            >
              {busy ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <RotateCcw size={13} />
              )}
              重置
            </Button>
          </div>
        </header>

        <div className="grid gap-5 lg:grid-cols-5">
          {/* ============ 左列：连接面板 ============ */}
          <section className="space-y-5 lg:col-span-2">
            {/* 二维码 / 连接状态 */}
            <Card className="border-border/70 bg-card/80 shadow-none">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 font-mono text-sm tracking-wide text-muted-foreground">
                  <QrCode size={15} className="text-[#34D399]" />
                  设备配对
                </CardTitle>
                <CardDescription className="text-xs">
                  通过 WhatsApp 扫描二维码完成多设备登录
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col items-center gap-4">
                {showQr ? (
                  <>
                    <div
                      key={snap?.qrKey}
                      className="qr-fade rounded-sm bg-white p-3 shadow-[0_0_40px_rgba(52,211,153,0.14)]"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={snap?.qr ?? ''}
                        alt="WhatsApp 登录二维码"
                        width={272}
                        height={272}
                        className="h-[272px] w-[272px]"
                      />
                    </div>
                    <ol className="w-full space-y-1.5 text-xs leading-5 text-muted-foreground">
                      <li className="flex gap-2">
                        <span className="font-mono text-[#34D399]">01</span>
                        打开手机 WhatsApp
                      </li>
                      <li className="flex gap-2">
                        <span className="font-mono text-[#34D399]">02</span>
                        进入 设置 → 已链接的设备
                      </li>
                      <li className="flex gap-2">
                        <span className="font-mono text-[#34D399]">03</span>
                        点击「关联设备」，扫描右侧二维码
                      </li>
                    </ol>
                  </>
                ) : (
                  <div className="flex min-h-[272px] w-full flex-col items-center justify-center gap-3 rounded-sm border border-dashed border-border/70 bg-muted/30 p-6 text-center">
                    {state === 'connected' ? (
                      <>
                        <div className="flex h-14 w-14 items-center justify-center rounded-full border border-[#34D399]/30 bg-[#34D399]/10">
                          <Phone size={24} className="text-[#34D399]" />
                        </div>
                        <div className="space-y-1">
                          <p className="text-sm font-medium text-foreground">
                            会话已建立
                          </p>
                          <button
                            type="button"
                            onClick={copyPhone}
                            className="font-mono text-xs text-[#34D399] hover:underline"
                            title="点击复制账号 JID"
                          >
                            {snap?.phone ?? 'unknown'} {copied && '✓ 已复制'}
                          </button>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          可前往右侧发送消息
                        </p>
                      </>
                    ) : (
                      <>
                        <Loader2
                          size={26}
                          className={`animate-spin text-[#60A5FA] ${
                            state === 'error' ? 'hidden' : ''
                          }`}
                        />
                        <div className="space-y-1">
                          <p className="text-sm font-medium text-foreground">
                            {state === 'error'
                              ? '连接异常'
                              : snap?.state === 'qr-required'
                                ? '二维码生成中…'
                                : STATE_LABEL[state] ?? '初始化中'}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {state === 'error'
                              ? snap?.error ?? '请尝试重置连接'
                              : '正在联系 WhatsApp 服务器…'}
                          </p>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* 聊天列表 */}
            <Card className="border-border/70 bg-card/80 shadow-none">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 font-mono text-sm tracking-wide text-muted-foreground">
                  <MessageSquareText size={15} className="text-[#34D399]" />
                  聊天列表
                  <Badge
                    variant="outline"
                    className="ml-1 h-5 border-border/60 px-1.5 font-mono text-[10px] text-muted-foreground"
                  >
                    {chats.length}
                  </Badge>
                </CardTitle>
                <CardDescription className="text-xs">
                  点击会话可筛选消息，并自动填入发送号码
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <Input
                  value={chatSearch}
                  onChange={(e) => setChatSearch(e.target.value)}
                  placeholder="搜索会话名称或号码…"
                  className="h-8 border-border/70 bg-muted/30 font-mono text-xs placeholder:text-muted-foreground/60"
                />
                <div className="scroll-terminal h-64 space-y-1 overflow-y-auto rounded-sm border border-border/60 bg-[#0B1016]/60 p-2">
                  {filteredChats.length === 0 ? (
                    <div className="flex h-full items-center justify-center px-3 text-center text-xs text-muted-foreground/70">
                      暂无聊天 · 连接后自动同步会话列表
                    </div>
                  ) : (
                    filteredChats.map((chat) => {
                      const active = selectedChatJid === chat.jid;
                      return (
                        <button
                          key={chat.jid}
                          type="button"
                          onClick={() => {
                            setSelectedChatJid(active ? null : chat.jid);
                            setNumber(active ? '' : chat.phone || chat.jid);
                            setFormError(null);
                          }}
                          className={`flex w-full items-center gap-2 rounded-sm px-2 py-2 text-left transition-colors ${
                            active
                              ? 'bg-[#34D399]/10 ring-1 ring-[#34D399]/30'
                              : 'hover:bg-muted/60'
                          }`}
                        >
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-sm border border-border/60 bg-muted/40 text-[#34D399]">
                            {chat.isGroup ? (
                              <UsersRound size={13} />
                            ) : (
                              <MessageSquareText size={13} />
                            )}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center justify-between gap-2">
                              <span className="truncate text-xs text-foreground">
                                {chat.name}
                              </span>
                              {chat.unreadCount > 0 && (
                                <span className="shrink-0 rounded-full bg-[#34D399]/20 px-1.5 font-mono text-[10px] text-[#34D399]">
                                  {chat.unreadCount}
                                </span>
                              )}
                            </span>
                            <span className="block truncate font-mono text-[10px] text-muted-foreground">
                              {lastByChat.get(chat.jid) || chat.phone || chat.jid}
                            </span>
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
                {selectedChatJid && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 w-full gap-1.5 text-xs text-muted-foreground"
                    onClick={() => {
                      setSelectedChatJid(null);
                      setNumber('');
                    }}
                  >
                    显示全部消息
                  </Button>
                )}
              </CardContent>
            </Card>

            {/* 操作区 */}
            <Card className="border-border/70 bg-card/80 shadow-none">
              <CardHeader className="pb-3">
                <CardTitle className="font-mono text-sm tracking-wide text-muted-foreground">
                  连接控制
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-2">
                <Button
                  variant={connected ? 'outline' : 'default'}
                  className="h-9 flex-1 gap-2"
                  disabled={busy || state === 'starting' || state === 'connecting'}
                  onClick={() => void runAction('start')}
                >
                  <RefreshCw size={15} />
                  {state === 'starting' || state === 'connecting'
                    ? '正在建立…'
                    : '开始连接'}
                </Button>
                <Button
                  variant="outline"
                  className="h-9 flex-1 gap-2 border-border/70"
                  disabled={busy || !snap || state === 'idle'}
                  onClick={() => void runAction('stop')}
                >
                  <Power size={15} />
                  停止
                </Button>
                <Button
                  variant="outline"
                  className="h-9 flex-1 gap-2 border-[#F87171]/30 text-[#F87171] hover:bg-[#F87171]/10 hover:text-[#F87171]"
                  disabled={busy}
                  onClick={() => void runAction('reset')}
                >
                  <RotateCcw size={15} />
                  重置并重连
                </Button>
              </CardContent>
            </Card>

            {/* 历史同步 */}
            <Card className="border-border/70 bg-card/80 shadow-none">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 font-mono text-sm tracking-wide text-muted-foreground">
                  <History size={15} className="text-[#34D399]" />
                  历史同步
                </CardTitle>
                <CardDescription className="text-xs">
                  开启后重建连接并拉取完整历史，耗时较长
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs text-foreground">拉取完整历史</p>
                    <p className="text-[11px] text-muted-foreground">
                      {snap?.historyProgress != null
                        ? `同步进度 ${snap.historyProgress}%`
                        : snap?.fullHistory
                          ? '已开启'
                          : '仅同步最近的会话'}
                    </p>
                  </div>
                  <Switch
                    checked={snap?.fullHistory ?? false}
                    disabled={busy || historySwitching}
                    onCheckedChange={(checked) => void toggleHistory(checked)}
                    aria-label="拉取完整历史"
                  />
                </div>
                {historySwitching && (
                  <div className="flex items-center gap-1.5 text-[11px] text-[#60A5FA]">
                    <Loader2 size={12} className="animate-spin" />
                    正在切换并重建连接…
                  </div>
                )}
              </CardContent>
            </Card>

            {formError && (
              <div className="flex items-start gap-2 rounded-sm border border-[#F87171]/30 bg-[#F87171]/10 px-3 py-2.5 text-xs leading-5 text-[#F87171]">
                <AlertCircle size={14} className="mt-0.5 shrink-0" />
                <span>{formError}</span>
              </div>
            )}
          </section>

          {/* ============ 右列：发送 / 消息 / 日志 ============ */}
          <section className="space-y-5 lg:col-span-3">
            {/* 消息发送 */}
            <Card className="border-border/70 bg-card/80 shadow-none">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 font-mono text-sm tracking-wide text-muted-foreground">
                  <Send size={15} className="text-[#34D399]" />
                  发送消息
                </CardTitle>
                <CardDescription className="text-xs">
                  可从已有联系人中搜索选择，或手动输入带区号的号码，例如 8613800138000
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleSend} className="space-y-3">
                  <div className="flex gap-2">
                    <Input
                      value={number}
                      onChange={(e) => setNumber(e.target.value)}
                      placeholder="8613800138000"
                      inputMode="tel"
                      disabled={!connected}
                      className="h-9 flex-1 border-border/70 bg-muted/30 font-mono text-sm placeholder:text-muted-foreground/60"
                    />
                    <Popover open={contactOpen} onOpenChange={setContactOpen}>
                      <PopoverTrigger asChild>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={!connected}
                          aria-label="选择已有联系人"
                          className="h-9 gap-1.5 border-border/70 px-3 font-mono text-xs text-muted-foreground"
                        >
                          <UsersRound size={14} />
                          联系人
                          <ChevronDown size={12} />
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent align="end" className="w-[320px] p-0">
                        <Command>
                          <CommandInput placeholder="搜索姓名或号码…" />
                          <CommandList>
                            <CommandEmpty>暂无联系人，可直接输入号码</CommandEmpty>
                            <CommandGroup heading={`已有联系人 ${contacts.length}`}>
                              {contacts.map((item) => {
                                const value = item.phone || item.jid;
                                return (
                                  <CommandItem
                                    key={item.jid}
                                    value={`${item.name} ${item.phone} ${item.jid}`}
                                    onSelect={() => {
                                      setNumber(value);
                                      setContactOpen(false);
                                      setFormError(null);
                                    }}
                                  >
                                    <span className="flex min-w-0 flex-col gap-0.5">
                                      <span className="truncate text-sm">{item.name}</span>
                                      <span className="truncate font-mono text-[11px] text-muted-foreground">
                                        {item.phone || item.jid}
                                      </span>
                                    </span>
                                  </CommandItem>
                                );
                              })}
                            </CommandGroup>
                          </CommandList>
                        </Command>
                      </PopoverContent>
                    </Popover>
                  </div>
                  {selectedContact && (
                    <div className="flex items-center gap-1.5 text-xs text-[#34D399]">
                      <UsersRound size={12} />
                      已选择联系人：{selectedContact.name}
                    </div>
                  )}
                  <Textarea
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    placeholder={
                      connected
                        ? '输入要发送的消息内容…'
                        : '请先完成扫码配对后再发送消息'
                    }
                    rows={3}
                    disabled={!connected}
                    className="resize-none border-border/70 bg-muted/30 font-mono text-sm placeholder:text-muted-foreground/60"
                  />
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-muted-foreground">
                      {text.length}/4000
                    </span>
                    <Button
                      type="submit"
                      size="sm"
                      className="h-8 gap-2"
                      disabled={!connected || sending || !text.trim() || !number.trim()}
                    >
                      {sending ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <Send size={14} />
                      )}
                      发送
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>

            {/* 消息流 */}
            <Card className="border-border/70 bg-card/80 shadow-none">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 font-mono text-sm tracking-wide text-muted-foreground">
                  <MessageSquareText size={15} className="text-[#34D399]" />
                  消息流
                  <Badge
                    variant="outline"
                    className="ml-1 h-5 border-border/60 px-1.5 font-mono text-[10px] text-muted-foreground"
                  >
                    {visibleMessages.length}
                  </Badge>
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div
                  ref={messageRef}
                  className="scroll-terminal h-52 overflow-y-auto space-y-2 rounded-sm border border-border/60 bg-[#0B1016]/60 p-3"
                >
                  {visibleMessages.length === 0 ? (
                    <div className="flex h-full items-center justify-center text-xs text-muted-foreground/70">
                      暂无消息 · 会话建立后收发将实时显示
                    </div>
                  ) : (
                    visibleMessages.map((m, i) => (
                      <div
                        key={`${m.ts}-${i}`}
                        className={`flex ${m.fromMe ? 'justify-end' : 'justify-start'}`}
                      >
                        <div
                          className={`max-w-[78%] rounded-sm px-3 py-2 text-sm leading-5 ${
                            m.fromMe
                              ? 'bg-[#34D399]/15 text-[#C9F5E3] ring-1 ring-[#34D399]/25'
                              : 'bg-muted/60 text-foreground ring-1 ring-border/50'
                          }`}
                        >
                          <div className="mb-0.5 flex items-center gap-2 font-mono text-[10px] text-muted-foreground">
                            <span>{m.fromMe ? '我' : shortJid(m.jid) || '对方'}</span>
                            <span>{fmtTime(m.ts)}</span>
                          </div>
                          <p className="break-words whitespace-pre-wrap">{m.text}</p>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </CardContent>
            </Card>

            {/* 实时日志 */}
            <Card className="border-border/70 bg-card/80 shadow-none">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 font-mono text-sm tracking-wide text-muted-foreground">
                  <Terminal size={15} className="text-[#34D399]" />
                  会话日志
                  <span className="ml-1 h-1.5 w-1.5 rounded-full bg-[#34D399] led-blink" />
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div
                  ref={logRef}
                  className="scroll-terminal h-56 overflow-y-auto rounded-sm border border-border/60 bg-[#0B1016]/60 p-3 font-mono text-xs leading-6"
                >
                  {(snap?.logs.length ?? 0) === 0 ? (
                    <div className="text-muted-foreground/50">
                      &gt; 等待连接事件…
                    </div>
                  ) : (
                    snap?.logs.map((log, i) => (
                      <div key={`${log.ts}-${i}`} className="log-entry flex gap-2">
                        <span className="shrink-0 text-[#3D4C59]">
                          {fmtTime(log.ts)}
                        </span>
                        <span
                          className={`shrink-0 ${LEVEL_COLOR[log.level]}`}
                        >
                          {String(log.level).toUpperCase().padEnd(7, ' ')}
                        </span>
                        <span className="break-all text-[#B9C7D2]">
                          {log.text}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </CardContent>
            </Card>
          </section>
        </div>

        {/* 底部署名 */}
        <footer className="mt-8 flex items-center justify-between border-t border-border/50 pt-4 text-[11px] text-muted-foreground/60">
          <span className="flex items-center gap-1.5">
            <ScanLine size={12} />
            WhatsApp 多设备网关 · 本地部署
          </span>
          <span className="font-mono">
            multi-device · realtime console
          </span>
        </footer>
      </div>
    </div>
  );
}