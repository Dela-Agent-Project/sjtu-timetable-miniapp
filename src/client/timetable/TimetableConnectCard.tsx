import { CalendarDays, LogIn } from 'lucide-react';
import { Button } from '../ui/button';
import { ConnectCard } from '../ui/connect-card';

export function TimetableConnectCard({
  busy,
  onConnect,
}: {
  busy: boolean;
  onConnect: () => void;
}) {
  return (
    <div className="flex min-h-0 flex-1 overflow-y-auto p-6">
      <ConnectCard
        className="m-auto"
        icon={CalendarDays}
        title="连接教学信息服务网"
        description="在独立 Edge／Chrome 窗口完成 jAccount 登录，随后读取课程、教师、教室和教学周。"
      >
        <Button disabled={busy} onClick={onConnect}>
          <LogIn className="size-4" />
          {busy ? '正在同步…' : '登录并同步'}
        </Button>
        <p className="text-xs text-ink-3">支持本科生和研究生课表。课程同步后可离线查看。</p>
      </ConnectCard>
    </div>
  );
}
