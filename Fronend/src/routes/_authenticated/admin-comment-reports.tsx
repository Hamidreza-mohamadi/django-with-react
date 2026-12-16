import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Check, Flag, MessageSquare, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getArticleCommentReports, updateArticleCommentReport } from "@/lib/shop/api";

export const Route = createFileRoute("/_authenticated/admin-comment-reports")({
  component: AdminCommentReportsPage,
});

const formatDate = (value: string) =>
  new Intl.DateTimeFormat("fa-IR", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));

function AdminCommentReportsPage() {
  const queryClient = useQueryClient();
  const [reportStatus, setReportStatus] = useState<"pending" | "reviewed" | "dismissed" | "all">("pending");
  const reportsQuery = useQuery({
    queryKey: ["cms", "comment-reports", reportStatus],
    queryFn: () => getArticleCommentReports({ data: { status: reportStatus, page: 1 } }),
  });
  const reportMutation = useMutation({
    mutationFn: ({ reportId, status }: { reportId: number; status: "reviewed" | "dismissed" }) =>
      updateArticleCommentReport({ data: { reportId, status } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["cms", "comment-reports"] }),
  });

  return (
    <main dir="rtl" className="min-h-screen bg-background">
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-bold"><Flag className="h-6 w-6" /> گزارش‌های دیدگاه</h1>
            <p className="mt-2 text-sm text-muted-foreground">گزارش‌های ارسال‌شده توسط کاربران را بررسی و تعیین تکلیف کنید.</p>
          </div>
          <Link to="/admin-comments" className="text-sm text-primary hover:underline">بازگشت به مدیریت دیدگاه‌ها</Link>
        </div>

        <div className="mt-7 flex justify-start">
          <select value={reportStatus} onChange={(event) => setReportStatus(event.target.value as typeof reportStatus)} className="rounded-md border border-input bg-background px-3 py-2 text-sm">
            <option value="pending">در انتظار بررسی</option>
            <option value="reviewed">بررسی‌شده</option>
            <option value="dismissed">ردشده</option>
            <option value="all">همه گزارش‌ها</option>
          </select>
        </div>

        {reportMutation.isError && <p role="alert" className="mt-4 rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{reportMutation.error instanceof Error ? reportMutation.error.message : "عملیات انجام نشد."}</p>}
        {reportsQuery.isLoading ? <p className="py-12 text-center text-sm text-muted-foreground">در حال دریافت گزارش‌ها...</p> :
          reportsQuery.isError ? <p role="alert" className="py-12 text-center text-sm text-destructive">دریافت گزارش‌ها انجام نشد.</p> :
          reportsQuery.data?.results.length ? <div className="mt-5 space-y-3">
            {reportsQuery.data.results.map((report) => (
              <article key={report.id} className="rounded-xl border border-border bg-card p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm font-semibold">{report.article_title} <span className="text-xs font-normal text-muted-foreground">· گزارش توسط @{report.reporter.username}</span></div>
                  <span className={`rounded-full px-2 py-1 text-xs ${report.status === "pending" ? "bg-amber-100 text-amber-800" : report.status === "reviewed" ? "bg-emerald-100 text-emerald-800" : "bg-muted text-muted-foreground"}`}>{report.status === "pending" ? "در انتظار بررسی" : report.status === "reviewed" ? "بررسی‌شده" : "رد گزارش"}</span>
                </div>
                <p className="mt-2 text-xs text-muted-foreground">{formatDate(report.created_at)} · نویسنده دیدگاه: @{report.comment_user}</p>
                <p className="mt-3 whitespace-pre-wrap rounded-md bg-muted/50 p-3 text-sm leading-7">{report.comment_text}</p>
                {report.reason && <p className="mt-2 text-sm"><strong>دلیل گزارش:</strong> {report.reason}</p>}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <a href={`/articles/${report.article_slug}#comments`} target="_blank" rel="noreferrer" className="text-xs text-primary hover:underline">مشاهده دیدگاه در مقاله</a>
                  {report.status === "pending" && <div className="flex gap-2">
                    <Button size="sm" variant="outline" disabled={reportMutation.isPending} onClick={() => reportMutation.mutate({ reportId: report.id, status: "reviewed" })}><Check className="ml-1 h-4 w-4" /> بررسی شد</Button>
                    <Button size="sm" variant="ghost" disabled={reportMutation.isPending} onClick={() => reportMutation.mutate({ reportId: report.id, status: "dismissed" })}><X className="ml-1 h-4 w-4" /> رد گزارش</Button>
                  </div>}
                </div>
              </article>
            ))}
          </div> : <div className="mt-5 rounded-xl border border-dashed border-border py-12 text-center text-sm text-muted-foreground">گزارشی برای این وضعیت وجود ندارد.</div>}
      </div>
    </main>
  );
}
