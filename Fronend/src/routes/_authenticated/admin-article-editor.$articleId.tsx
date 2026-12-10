import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import { Mark, mergeAttributes } from "@tiptap/core";
import TextAlign from "@tiptap/extension-text-align";
import { TableKit } from "@tiptap/extension-table";
import StarterKit from "@tiptap/starter-kit";
import Image from "@tiptap/extension-image";
import { ArrowRight, AlignCenter, AlignLeft, AlignRight, Bold, Check, Eye, ImagePlus, Italic, Link2, Quote, Table as TableIcon, X, List, ListOrdered, Loader2, Save, Strikethrough, Underline as UnderlineIcon } from "lucide-react";
import {
  createManagedArticle, createArticleCategory, createArticleTag, getArticleCategories, getArticleTags, getManagedArticle,
  updateManagedArticle, uploadManagedArticleImage, getArticleCmsCapabilities,
  publishManagedArticle,
  unpublishManagedArticle, deleteManagedArticle, updateManagedArticleWorkflow,
  type ManagedArticleInput,
} from "@/lib/shop/api";

export const Route = createFileRoute("/_authenticated/admin-article-editor/$articleId")({
  component: ArticleEditorPage,
});

const emptyDoc = { type: "doc", content: [{ type: "paragraph" }] };
type EditorState = {
  title: string; short_description: string; content: string; content_json: Record<string, unknown>;
  category: number[]; tags: number[]; meta_title: string; meta_description: string; image_alt: string;
};
const MEDIA_BASE_URL = (import.meta.env.VITE_MEDIA_BASE_URL || "http://localhost:8000").replace(/\/$/, "");

function mapImageSources(value: unknown, mapSource: (source: string) => string): unknown {
  if (Array.isArray(value)) return value.map((item) => mapImageSources(item, mapSource));
  if (!value || typeof value !== "object") return value;
  const node = value as Record<string, unknown>;
  const mapped = Object.fromEntries(Object.entries(node).map(([key, item]) => [key, mapImageSources(item, mapSource)]));
  if (mapped.type === "image" && mapped.attrs && typeof mapped.attrs === "object") {
    const attrs = mapped.attrs as Record<string, unknown>;
    if (typeof attrs.src === "string") mapped.attrs = { ...attrs, src: mapSource(attrs.src) };
  }
  return mapped;
}

function normalizeArticleLinkHref(value: string): string {
  const href = value.trim();
  const firstPathSegment = href.split(/[?#]/, 1)[0].split("/")[0];
  const looksLikeDomain = (firstPathSegment.includes(".") && !firstPathSegment.startsWith(".")) || firstPathSegment.startsWith("localhost:");
  return !/^(?:https?:|mailto:|tel:)/i.test(href) && looksLikeDomain ? `https://${href}` : href;
}

function normalizeArticleLinkSources(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalizeArticleLinkSources);
  if (!value || typeof value !== "object") return value;
  const node = value as Record<string, unknown>;
  const mapped = Object.fromEntries(Object.entries(node).map(([key, item]) => [key, normalizeArticleLinkSources(item)]));
  if (mapped.type === "link" && mapped.attrs && typeof mapped.attrs === "object") {
    const attrs = mapped.attrs as Record<string, unknown>;
    if (typeof attrs.href === "string") mapped.attrs = { ...attrs, href: normalizeArticleLinkHref(attrs.href) };
  }
  return mapped;
}

const blank: EditorState = {
  title: "", short_description: "", content: "", content_json: emptyDoc,
  category: [], tags: [], meta_title: "", meta_description: "", image_alt: "",
};

const TextStyle = Mark.create({
  name: "textStyle",
  addAttributes() {
    return {
      fontSize: {
        default: null,
        parseHTML: (element) => element.style.fontSize || null,
        renderHTML: (attributes) => attributes.fontSize ? { style: `font-size: ${attributes.fontSize}` } : {},
      },
      color: {
        default: null,
        parseHTML: (element) => element.style.color || null,
        renderHTML: (attributes) => attributes.color ? { style: `color: ${attributes.color}` } : {},
      },
      backgroundColor: {
        default: null,
        parseHTML: (element) => element.style.backgroundColor || null,
        renderHTML: (attributes) => attributes.backgroundColor ? { style: `background-color: ${attributes.backgroundColor}` } : {},
      },
    };
  },
  parseHTML() { return [{ tag: "span[style]" }]; },
  renderHTML({ HTMLAttributes }) { return ["span", mergeAttributes(HTMLAttributes), 0]; },
});

function ToolButton({ label, onClick, editor, activeName, activeAttrs, children }: { label: string; onClick: () => void; editor: ReturnType<typeof useEditor>; activeName?: string; activeAttrs?: { textAlign: string }; children: ReactNode }) {
  const active = useEditorState({ editor, selector: ({ editor: current }) => Boolean(current && ((activeName && current.isActive(activeName)) || (activeAttrs && current.isActive(activeAttrs)))) });
  return <button type="button" title={label} aria-label={label} onMouseDown={(event) => event.preventDefault()} onClick={onClick} className={`rounded-lg border p-2 transition ${active ? "border-primary bg-primary/10 text-primary" : "border-border hover:bg-muted"}`}>{children}</button>;
}

function EditorStyleSelect({ editor, attribute, defaultValue, onMouseDown, onChange, className, children, label }: { editor: ReturnType<typeof useEditor>; attribute: "fontSize" | "color"; defaultValue: string; onMouseDown: () => void; onChange: (value: string) => void; className?: string; children: ReactNode; label: string }) {
  const value = useEditorState({ editor, selector: ({ editor: current }) => current?.getAttributes("textStyle")[attribute] ?? defaultValue });
  return <select aria-label={label} value={value} onMouseDown={onMouseDown} onChange={(event) => onChange(event.target.value)} className={className}>{children}</select>;
}

function ArticleEditorPage() {
  const { articleId } = Route.useParams();
  const isNew = articleId === "new";
  const id = Number(articleId);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<EditorState>(blank);
  const editorSelection = useRef<{ from: number; to: number } | null>(null);
  const [articleKey, setArticleKey] = useState<number | null>(isNew ? null : id);
  const [message, setMessage] = useState("");
  const [scheduledAt, setScheduledAt] = useState("");
  const [slug, setSlug] = useState("");
  const [categorySearch, setCategorySearch] = useState("");
  const [tagSearch, setTagSearch] = useState("");
  const [uploading, setUploading] = useState(false);
  const [linkDialogOpen, setLinkDialogOpen] = useState(false);
  const [linkHref, setLinkHref] = useState("");
  const [linkOpenInNewTab, setLinkOpenInNewTab] = useState(true);
  const [linkDialogPosition, setLinkDialogPosition] = useState({ top: 0, left: 16 });
  const editorContainerRef = useRef<HTMLDivElement>(null);
  const [coverImageUrl, setCoverImageUrl] = useState<string | null>(null);
  const coverImageInput = useRef<HTMLInputElement>(null);
  const publishingNewArticle = useRef(false);
  const capabilities = useQuery({ queryKey: ["cms", "capabilities"], queryFn: () => getArticleCmsCapabilities() });
  const permissions = capabilities.data?.permissions;
  const article = useQuery({
    queryKey: ["cms", "article", id],
    queryFn: () => getManagedArticle({ data: { articleId: id } }),
    enabled: !isNew && Number.isInteger(id) && id > 0,
  });
  const categories = useQuery({ queryKey: ["cms", "categories"], queryFn: () => getArticleCategories() });
  const tags = useQuery({ queryKey: ["cms", "tags"], queryFn: () => getArticleTags() });

  useEffect(() => {
    if (article.data) {
      const value = article.data;
      setForm({
        title: value.title ?? "", short_description: value.short_description ?? "",
        content: value.content ?? "", content_json: value.content_json ?? emptyDoc,
        category: value.category ?? [], tags: value.tags ?? [],
        meta_title: value.meta_title ?? "", meta_description: value.meta_description ?? "",
        image_alt: value.image_alt ?? "",
        });
      setSlug(value.slug ?? "");
      setCoverImageUrl(value.image ?? null);
      setArticleKey(value.id);
    }
  }, [article.data]);



  const extensions = useMemo(() => [
    StarterKit.configure({ heading: { levels: [2, 3, 4] }, link: { openOnClick: false, autolink: false, linkOnPaste: false, defaultProtocol: "", HTMLAttributes: { rel: "noopener noreferrer", class: "text-blue-600 no-underline cursor-pointer" } } }),
    TextStyle,
    TextAlign.configure({ types: ["heading", "paragraph"], alignments: ["left", "center", "right"] }),
    TableKit.configure({ table: { resizable: true } }),
    Image.configure({ inline: false, allowBase64: false }),
  ], []);
  const editor = useEditor({
    extensions,
    content: form.content_json,
    immediatelyRender: false,
    editorProps: { attributes: { dir: "rtl", spellcheck: "false", class: "prose prose-sm max-w-none min-h-[360px] px-5 py-4 text-[15px] text-[#111827] text-right outline-none focus:outline-none [&_ul]:list-disc [&_ul]:pr-6 [&_ol]:list-decimal [&_ol]:pr-6 [&_li]:my-1 [&_a]:no-underline [&_blockquote]:border-r-4 [&_blockquote]:border-primary [&_blockquote]:bg-muted/50 [&_blockquote]:px-4 [&_blockquote]:py-2 [&_table]:w-full [&_table]:border-collapse [&_th]:border [&_th]:border-border [&_th]:bg-muted [&_th]:p-2 [&_td]:border [&_td]:border-border [&_td]:p-2" } },
    onSelectionUpdate: ({ editor: current }) => {
      const { from, to } = current.state.selection;
      editorSelection.current = { from, to };
    },
  });
  useEffect(() => {
    if (editor && article.data?.content_json) {
      const content = normalizeArticleLinkSources(mapImageSources(article.data.content_json, (src) => src.startsWith("http") ? src : `${MEDIA_BASE_URL}${src}`));
      editor.commands.setContent(content as never);
    }
  }, [editor, article.data]);

  function toggleCategory(categoryId: number, checked: boolean) {
    const options = categories.data ?? [];
    const selected = new Set(form.category);
    if (checked) {
      selected.add(categoryId);
      let current = options.find((item) => item.id === categoryId);
      while (current?.parent) {
        selected.add(current.parent);
        const parentId = current.parent;
        current = options.find((item) => item.id === parentId);
      }
    } else {
      const removed = new Set<number>([categoryId]);
      let changed = true;
      while (changed) {
        changed = false;
        for (const item of options) {
          if (item.parent && removed.has(item.parent) && !removed.has(item.id)) {
            removed.add(item.id);
            changed = true;
          }
        }
      }
      for (const id of removed) selected.delete(id);
    }
    setForm((previous) => ({ ...previous, category: Array.from(selected) }));
  }

  const workflowMutation = useMutation({
    mutationFn: async () => {
      if (!articleKey) throw new Error("ابتدا مقاله را ذخیره کنید.");
      return publishManagedArticle({ data: {
        articleId: articleKey,
        ...(scheduledAt ? { scheduled_at: new Date(scheduledAt).toISOString() } : {}),
      } });
    },
    onSuccess: async (saved) => {
      setMessage("مقاله با موفقیت منتشر یا زمان‌بندی شد.");
      await queryClient.invalidateQueries({ queryKey: ["cms"] });
      setArticleKey(saved.id);
      if (saved.status !== "draft") navigate({ to: "/admin-articles" });
    },
    onError: (error) => setMessage(error.message || "تغییر وضعیت مقاله ناموفق بود."),
  });

  const statusMutation = useMutation({
    mutationFn: (action: "save_draft" | "submit_review" | "approve" | "reject") => {
      if (!articleKey) throw new Error("ابتدا مقاله را ذخیره کنید.");
      return updateManagedArticleWorkflow({ data: { articleId: articleKey, action } });
    },
    onSuccess: async (saved, action) => {
      const messages = {
        save_draft: "مقاله به‌صورت پیش‌نویس ذخیره شد.",
        submit_review: "مقاله برای بررسی ویراستار ارسال شد.",
        approve: "مقاله تأیید شد.",
        reject: "مقاله رد شد و به پیش‌نویس برگشت."
      };
      setMessage(messages[action]);
      setArticleKey(saved.id);
      await queryClient.invalidateQueries({ queryKey: ["cms"] });
      if (!isNew) await article.refetch();
    },
    onError: (error) => setMessage(error.message || "تغییر وضعیت مقاله ناموفق بود."),
  });

  async function handleStatusAction(action: "save_draft" | "submit_review" | "approve" | "reject") {
    publishingNewArticle.current = true;
    try {
      const saved = await saveMutation.mutateAsync();
      setArticleKey(saved.id);
      await statusMutation.mutateAsync(action);
      if (isNew) navigate({ to: "/admin-article-editor/$articleId", params: { articleId: String(saved.id) }, replace: true });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "ذخیره یا تغییر وضعیت مقاله ناموفق بود.");
    } finally {
      publishingNewArticle.current = false;
    }
  }

  const unpublishMutation = useMutation({
    mutationFn: () => {
      if (!articleKey) throw new Error("شناسه مقاله در دسترس نیست.");
      return unpublishManagedArticle({ data: { articleId: articleKey } });
    },
    onSuccess: async () => {
      setMessage("انتشار مقاله لغو شد و مقاله به بایگانی منتقل شد (لغو انتشار).");
      await queryClient.invalidateQueries({ queryKey: ["cms"] });
      await article.refetch();
    },
    onError: (error) => setMessage(error.message || "لغو انتشار ناموفق بود."),
  });

  const deleteMutation = useMutation({
    mutationFn: () => {
      if (!articleKey) throw new Error("شناسه مقاله در دسترس نیست.");
      return deleteManagedArticle({ data: { articleId: articleKey } });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["cms"] });
      navigate({ to: "/admin-articles" });
    },
    onError: (error) => setMessage(error.message || "حذف مقاله ناموفق بود."),
  });

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload: ManagedArticleInput = {
        title: form.title.trim(), short_description: form.short_description,
        content: form.content, content_json: normalizeArticleLinkSources(mapImageSources(editor?.getJSON() ?? form.content_json, (src) => src.startsWith(MEDIA_BASE_URL) ? src.slice(MEDIA_BASE_URL.length) : src)) as Record<string, unknown>,
        category: form.category, tags: form.tags,
        ...(permissions?.manage_roles ? { slug: slug.trim() } : {}),
        meta_title: form.meta_title, meta_description: form.meta_description, image_alt: form.image_alt,
      };
      if (articleKey) return updateManagedArticle({ data: { ...payload, articleId: articleKey } });
      return createManagedArticle({ data: payload });
    },
    onSuccess: async (saved) => {
      setArticleKey(saved.id);
      setMessage("مقاله با موفقیت ذخیره شد.");
      await queryClient.invalidateQueries({ queryKey: ["cms"] });
      if (!isNew) await article.refetch();
      if (isNew && !publishingNewArticle.current) navigate({ to: "/admin-article-editor/$articleId", params: { articleId: String(saved.id) }, replace: true });
    },
    onError: (error) => setMessage(error.message || "ذخیره مقاله ناموفق بود."),
  });

  async function handlePublish() {
    if (isNew && !articleKey) {
      publishingNewArticle.current = true;
      try {
        const saved = await saveMutation.mutateAsync();
        await publishManagedArticle({ data: {
          articleId: saved.id,
          ...(scheduledAt ? { scheduled_at: new Date(scheduledAt).toISOString() } : {}),
        } });
        setMessage(scheduledAt ? "مقاله برای انتشار زمان‌بندی شد." : "مقاله مستقیماً منتشر شد.");
        await queryClient.invalidateQueries({ queryKey: ["cms"] });
        navigate({ to: "/admin-articles" });
        return;
      } catch (error) {
        setMessage(error instanceof Error ? error.message : "انتشار مقاله ناموفق بود.");
      } finally {
        publishingNewArticle.current = false;
      }
      return;
    }
    workflowMutation.mutate();
  }

  async function handleImage(file?: File, isCover = false) {
    if (!file) return;
    let targetArticleId = articleKey;
    if (!targetArticleId) {
      if (!form.title.trim()) {
        setMessage("برای بارگذاری تصویر، ابتدا عنوان مقاله را وارد کنید.");
        return;
      }
      try {
        const saved = await saveMutation.mutateAsync();
        targetArticleId = saved.id;
      } catch {
        return;
      }
    }
    if (!file.type.startsWith("image/") || file.size > 5 * 1024 * 1024) {
      setMessage("فقط تصویر با حجم حداکثر ۵ مگابایت مجاز است.");
      return;
    }
    setUploading(true); setMessage("");
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      let binary = ""; bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
      const uploaded = await uploadManagedArticleImage({ data: {
        articleId: targetArticleId, fileName: file.name, mimeType: file.type,
        base64: btoa(binary), altText: form.image_alt, isCover,
      } });
      const src = uploaded.url.startsWith("http") ? uploaded.url : `${MEDIA_BASE_URL}${uploaded.url}`;
      if (isCover) {
        setCoverImageUrl(src);
        setMessage("تصویر اصلی مقاله ذخیره شد.");
      } else {
        editor?.chain().focus().setImage({ src, alt: form.image_alt }).run();
        setMessage("تصویر بارگذاری و به متن اضافه شد.");
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "بارگذاری تصویر ناموفق بود.");
    } finally { setUploading(false); }
  }

  const field = (key: keyof EditorState, value: string) => setForm((previous) => ({ ...previous, [key]: value }));

  function applyTextStyle(attribute: "fontSize" | "color" | "backgroundColor", value: string) {
    if (!editor) return;
    const selection = editorSelection.current ?? { from: editor.state.selection.from, to: editor.state.selection.to };
    editor.chain().focus().setTextSelection(selection).setMark("textStyle", { [attribute]: value || null }).run();
  }
  async function openArticlePreview() {
    const previewTab = window.open("about:blank", "_blank");
    if (!previewTab) { setMessage("مرورگر اجازه باز کردن زبانه جدید را نداد؛ پنجره‌های بازشو را فعال کنید."); return; }
    previewTab.document.write("<p dir='rtl' style='font-family:sans-serif;padding:2rem'>در حال آماده‌سازی پیش‌نمایش مقاله…</p>");
    try { const saved = await saveMutation.mutateAsync(); previewTab.location.href = `/articles/${encodeURIComponent(saved.slug || `preview-${saved.id}`)}?previewId=${saved.id}`; }
    catch { previewTab.close(); }
  }

  if (!isNew && article.isLoading) return <main dir="rtl" className="mx-auto max-w-5xl p-8 text-center text-muted-foreground">در حال دریافت مقاله…</main>;
  if (!isNew && article.isError) return <main dir="rtl" className="mx-auto max-w-5xl p-8"><p className="text-destructive">{article.error.message}</p><Link to="/admin-articles" className="mt-4 inline-block text-primary">بازگشت به فهرست</Link></main>;


  return <main dir="rtl" className="min-h-screen bg-muted/30">
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div><Link to="/admin-articles" className="mb-3 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-primary"><ArrowRight className="h-4 w-4" /> بازگشت به داشبورد مقاله‌ها</Link><h1 className="text-2xl font-bold">{isNew ? "ایجاد مقاله جدید" : "ویرایش مقاله"}</h1><p className="mt-1 text-sm text-muted-foreground">محتوا را بنویسید، ذخیره کنید یا در صورت داشتن مجوز مستقیماً منتشر کنید.</p></div>
        <div className="flex items-center gap-2">
          {!isNew && articleKey && permissions?.moderate_comments && <Link to="/admin-comments" search={{ article: articleKey }} title="مدیریت دیدگاه‌های این مقاله" aria-label="مدیریت دیدگاه‌های این مقاله" className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-3 text-sm font-semibold text-primary hover:bg-muted">مدیریت دیدگاه‌ها</Link>}
          <button type="button" onClick={() => void openArticlePreview()} className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-3 text-sm font-semibold hover:bg-muted"><Eye className="h-4 w-4" /> پیش‌نمایش در سایت</button>
        </div>
      </div>
      {message && <p role="status" className={`mb-4 rounded-xl border p-3 text-sm ${message.includes("موفقیت") || message.includes("اضافه شد") ? "border-emerald-300 bg-emerald-50 text-emerald-800" : "border-amber-300 bg-amber-50 text-amber-800"}`}>{message}</p>}
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <section className="space-y-5">
          <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
            <label className="mb-2 block text-sm font-medium">عنوان مقاله</label>
            <input value={form.title} onChange={(event) => field("title", event.target.value)} maxLength={80} placeholder="عنوان مقاله را وارد کنید" className="w-full rounded-xl border border-border bg-background px-4 py-3 text-lg font-semibold outline-none focus:border-primary" />
            <label className="mb-2 mt-5 block text-sm font-medium">خلاصه مقاله</label>
            <textarea value={form.short_description} onChange={(event) => field("short_description", event.target.value)} rows={3} className="w-full resize-y rounded-xl border border-border bg-background px-4 py-3 outline-none focus:border-primary" placeholder="خلاصه‌ای کوتاه برای معرفی مقاله…" />
          </div>
          <div ref={editorContainerRef} className="relative overflow-visible rounded-2xl border border-border bg-card shadow-sm">
            <div className="flex flex-wrap gap-2 border-b border-border p-3">
              <ToolButton label="متن ضخیم" editor={editor} activeName="bold" onClick={() => editor?.chain().focus().toggleBold().run()}><Bold className="h-4 w-4" /></ToolButton>
              <ToolButton label="ایتالیک" editor={editor} activeName="italic" onClick={() => editor?.chain().focus().toggleItalic().run()}><Italic className="h-4 w-4" /></ToolButton>
              <ToolButton label="زیرخط" editor={editor} activeName="underline" onClick={() => editor?.chain().focus().toggleUnderline().run()}><UnderlineIcon className="h-4 w-4" /></ToolButton>
              <ToolButton label="خط‌خورده" editor={editor} activeName="strike" onClick={() => editor?.chain().focus().toggleStrike().run()}><Strikethrough className="h-4 w-4" /></ToolButton>
              <span className="mx-1 w-px bg-border" />
              <ToolButton label="فهرست نشانه‌دار" editor={editor} activeName="bulletList" onClick={() => editor?.chain().focus().toggleBulletList().run()}><List className="h-4 w-4" /></ToolButton>
              <ToolButton label="فهرست شماره‌دار" editor={editor} activeName="orderedList" onClick={() => editor?.chain().focus().toggleOrderedList().run()}><ListOrdered className="h-4 w-4" /></ToolButton>
              <ToolButton label="راست‌چین" editor={editor} activeAttrs={{ textAlign: "right" }} onClick={() => editor?.chain().focus().setTextAlign("right").run()}><AlignRight className="h-4 w-4" /></ToolButton>
              <ToolButton label="وسط‌چین" editor={editor} activeAttrs={{ textAlign: "center" }} onClick={() => editor?.chain().focus().setTextAlign("center").run()}><AlignCenter className="h-4 w-4" /></ToolButton>
              <ToolButton label="چپ‌چین" editor={editor} activeAttrs={{ textAlign: "left" }} onClick={() => editor?.chain().focus().setTextAlign("left").run()}><AlignLeft className="h-4 w-4" /></ToolButton>
              <ToolButton label="نقل‌قول" editor={editor} activeName="blockquote" onClick={() => editor?.chain().focus().toggleBlockquote().run()}><Quote className="h-4 w-4" /></ToolButton>
              <ToolButton label="افزودن جدول ۳ در ۳" editor={editor} onClick={() => editor?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}><TableIcon className="h-4 w-4" /></ToolButton>
              <button type="button" title="افزودن ردیف" aria-label="افزودن ردیف" onMouseDown={(event) => event.preventDefault()} onClick={() => editor?.chain().focus().addRowAfter().run()} className="rounded-lg border border-border px-2 py-2 text-xs hover:bg-muted">+ ردیف</button>
              <button type="button" title="افزودن ستون" aria-label="افزودن ستون" onMouseDown={(event) => event.preventDefault()} onClick={() => editor?.chain().focus().addColumnAfter().run()} className="rounded-lg border border-border px-2 py-2 text-xs hover:bg-muted">+ ستون</button>
              <button type="button" title="حذف ردیف" aria-label="حذف ردیف" onMouseDown={(event) => event.preventDefault()} onClick={() => editor?.chain().focus().deleteRow().run()} className="rounded-lg border border-border px-2 py-2 text-xs hover:bg-muted">− ردیف</button>
              <button type="button" title="حذف ستون" aria-label="حذف ستون" onMouseDown={(event) => event.preventDefault()} onClick={() => editor?.chain().focus().deleteColumn().run()} className="rounded-lg border border-border px-2 py-2 text-xs hover:bg-muted">− ستون</button>
              <button type="button" title="حذف جدول" aria-label="حذف جدول" onMouseDown={(event) => event.preventDefault()} onClick={() => editor?.chain().focus().deleteTable().run()} className="rounded-lg border border-border px-2 py-2 text-xs text-destructive hover:bg-destructive/10">حذف جدول</button>
              <ToolButton label="افزودن یا ویرایش لینک" editor={editor} activeName="link" onClick={() => {
                if (!editor) return;
                const selection = editor.state.selection;
                if (selection.empty && !editor.isActive("link")) {
                  window.alert("برای افزودن لینک، ابتدا متن موردنظر را انتخاب کنید.");
                  return;
                }
                const currentLink = editor.getAttributes("link");
                editorSelection.current = { from: selection.from, to: selection.to };
                setLinkHref(currentLink.href || "");
                setLinkOpenInNewTab(currentLink.href ? currentLink.target === "_blank" : true);
                const browserSelection = window.getSelection();
                const selectionRange = browserSelection?.rangeCount ? browserSelection.getRangeAt(0) : null;
                const selectionRect = selectionRange?.getBoundingClientRect();
                const editorContainer = editorContainerRef.current;
                if (selectionRect && editorContainer && (selectionRect.width || selectionRect.height)) {
                  const containerRect = editorContainer.getBoundingClientRect();
                  const popoverWidth = Math.min(340, containerRect.width - 32);
                  const popoverHeight = 48;
                  const left = selectionRect.left + selectionRect.width / 2 - containerRect.left - popoverWidth / 2;
                  const above = selectionRect.top - containerRect.top - popoverHeight - 8;
                  const below = selectionRect.bottom - containerRect.top + 8;
                  setLinkDialogPosition({
                    top: above >= 8 ? above : below,
                    left: Math.max(16, Math.min(left, containerRect.width - popoverWidth - 16)),
                  });
                }
                setLinkDialogOpen(true);
              }}><Link2 className="h-4 w-4" /></ToolButton>
              <label className="flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-xs" title="اندازه متن">
                <span>اندازه</span>
                <EditorStyleSelect label="اندازه متن" editor={editor} attribute="fontSize" defaultValue="15px" onMouseDown={() => { if (editor) editorSelection.current = { from: editor.state.selection.from, to: editor.state.selection.to }; }} onChange={(value) => applyTextStyle("fontSize", value)} className="max-w-20 bg-transparent py-1 outline-none">
                  <option value="12px">۱۲</option><option value="14px">۱۴</option><option value="15px">۱۵</option><option value="16px">۱۶</option><option value="18px">۱۸</option><option value="20px">۲۰</option><option value="24px">۲۴</option><option value="28px">۲۸</option><option value="32px">۳۲</option>
                </EditorStyleSelect>
              </label>
              <label className="flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-xs" title="رنگ متن">
                <span>رنگ</span>
                <EditorStyleSelect label="رنگ متن" editor={editor} attribute="color" defaultValue="#111827" onMouseDown={() => { if (editor) editorSelection.current = { from: editor.state.selection.from, to: editor.state.selection.to }; }} onChange={(value) => applyTextStyle("color", value)} className="max-w-24 bg-transparent py-1 outline-none">
                  <option value="#111827">مشکی</option><option value="#374151">ذغالی</option><option value="#6B7280">خاکستری</option><option value="#DC2626">قرمز</option><option value="#2563EB">آبی</option><option value="#059669">سبز</option><option value="#EAB308">زرد</option><option value="#EC4899">صورتی</option><option value="#9333EA">بنفش</option><option value="#F97316">نارنجی</option><option value="#FFFFFF">سفید</option>
                </EditorStyleSelect>
              </label>
              <label className="flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-xs" title="رنگ پس‌زمینه متن">
                <span>هایلایت</span>
                <EditorStyleSelect label="رنگ پس‌زمینه متن" editor={editor} attribute="backgroundColor" defaultValue="" onMouseDown={() => { if (editor) editorSelection.current = { from: editor.state.selection.from, to: editor.state.selection.to }; }} onChange={(value) => applyTextStyle("backgroundColor", value)} className="max-w-24 bg-transparent py-1 outline-none">
                  <option value="">بدون رنگ</option><option value="#FEF08A">زرد</option><option value="#BBF7D0">سبز</option><option value="#BFDBFE">آبی</option><option value="#FBCFE8">صورتی</option><option value="#FED7AA">نارنجی</option><option value="#E9D5FF">بنفش</option><option value="#E5E7EB">خاکستری</option>
                </EditorStyleSelect>
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs hover:bg-muted"><ImagePlus className="h-4 w-4" /> {uploading ? "در حال بارگذاری…" : "تصویر"}<input type="file" accept="image/*" className="hidden" disabled={uploading || saveMutation.isPending} onChange={(event) => { void handleImage(event.target.files?.[0]); event.currentTarget.value = ""; }} /></label>
            </div>
            {linkDialogOpen && <form onSubmit={(event) => {
              event.preventDefault();
              if (!editor) return;
              const href = normalizeArticleLinkHref(linkHref);
              const selection = editorSelection.current ?? { from: editor.state.selection.from, to: editor.state.selection.to };
              if (!href) {
                editor.chain().focus().setTextSelection(selection).extendMarkRange("link").unsetLink().run();
              } else {
                editor.chain().focus().setTextSelection(selection).setMark("link", { href, target: linkOpenInNewTab ? "_blank" : null }).setMark("textStyle", { color: "#2563EB" }).run();
              }
              setLinkDialogOpen(false);
            }} style={{ position: "absolute", top: linkDialogPosition.top, left: linkDialogPosition.left, zIndex: 50, width: "min(340px, calc(100% - 32px))" }} className="flex items-center gap-1.5 rounded-full border border-border bg-card p-1.5 shadow-lg">
              <input id="article-link-url" autoFocus dir="ltr" value={linkHref} onChange={(event) => setLinkHref(event.target.value)} placeholder="نشانی پیوند" aria-label="نشانی پیوند" className="min-w-0 flex-1 bg-transparent px-3 py-2 text-left text-sm outline-none placeholder:text-muted-foreground" />
              <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => setLinkDialogOpen(false)} title="انصراف" aria-label="انصراف" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-foreground"><X className="h-4 w-4" /></button>
              <button type="submit" disabled={!linkHref.trim()} title="ثبت پیوند" aria-label="ثبت پیوند" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition hover:bg-primary/90 disabled:opacity-40"><Check className="h-4 w-4" /></button>
            </form>}
            <div onClickCapture={() => {
              if (linkDialogOpen) setLinkDialogOpen(false);
            }}>
              <EditorContent editor={editor} />
            </div>
          </div>
          <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
            <h2 className="mb-4 font-semibold">تنظیمات سئو</h2>
            <label className="mb-2 block text-sm font-medium">عنوان سئو <span className="text-muted-foreground">({form.meta_title.length}/70)</span></label>
            <input value={form.meta_title} maxLength={70} onChange={(event) => field("meta_title", event.target.value)} className="mb-4 w-full rounded-xl border border-border bg-background px-3 py-2.5" placeholder="عنوان نمایش در موتورهای جست‌وجو" />
            <label className="mb-2 block text-sm font-medium">توضیحات سئو <span className="text-muted-foreground">({form.meta_description.length}/160)</span></label>
            <textarea value={form.meta_description} maxLength={160} rows={3} onChange={(event) => field("meta_description", event.target.value)} className="w-full rounded-xl border border-border bg-background px-3 py-2.5" placeholder="توضیح کوتاه برای نتایج جست‌وجو" />
          </div>
        </section>
        <aside className="space-y-5">
          <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
            <h2 className="mb-3 font-semibold">دسته‌بندی‌ها</h2>
            <div className="flex gap-2"><input value={categorySearch} onChange={(event) => setCategorySearch(event.target.value)} className="min-w-0 flex-1 rounded-lg border border-border bg-background px-3 py-2 text-sm" /><button type="button" disabled={!categorySearch.trim() || !!categories.data?.some((item) => item.is_active && (item.title.trim().toLocaleLowerCase() === categorySearch.trim().toLocaleLowerCase()))} onClick={async () => { try { const item = await createArticleCategory({ data: { title: categorySearch.trim() } }); await queryClient.invalidateQueries({ queryKey: ["cms", "categories"] }); setForm((p) => ({ ...p, category: [...new Set([...p.category, item.id])] })); setCategorySearch(""); } catch (err) { setMessage(err instanceof Error ? err.message : "ایجاد دسته‌بندی ناموفق بود."); } }} className="rounded-lg bg-primary px-3 py-2 text-sm text-primary-foreground disabled:opacity-40">+</button></div>
            <div className="mt-3 max-h-44 space-y-2 overflow-y-auto rounded-lg border border-border p-3">{categories.data?.filter((item) => item.is_active && (item.title.toLocaleLowerCase().startsWith(categorySearch.trim().toLocaleLowerCase()))).map((item) => <label key={item.id} className="flex cursor-pointer items-center gap-2 text-sm"><input type="checkbox" checked={form.category.includes(item.id)} onChange={(event) => toggleCategory(item.id, event.target.checked)} />{item.title}</label>)}</div>
             <Link to="/admin-taxonomies" className="mt-3 inline-flex text-xs text-primary hover:underline">مدیریت دسته‌بندی‌ها</Link>
          </section>
          <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
            <h2 className="mb-3 font-semibold">برچسب‌ها</h2>
            <div className="flex gap-2"><input value={tagSearch} onChange={(event) => setTagSearch(event.target.value)} className="min-w-0 flex-1 rounded-lg border border-border bg-background px-3 py-2 text-sm" /><button type="button" disabled={!tagSearch.trim() || !!tags.data?.some((item) => item.is_active && (item.title.trim().toLocaleLowerCase() === tagSearch.trim().toLocaleLowerCase()))} onClick={async () => { try { const item = await createArticleTag({ data: { title: tagSearch.trim() } }); await queryClient.invalidateQueries({ queryKey: ["cms", "tags"] }); setForm((p) => ({ ...p, tags: [...new Set([...p.tags, item.id])] })); setTagSearch(""); } catch (err) { setMessage(err instanceof Error ? err.message : "ایجاد برچسب ناموفق بود."); } }} className="rounded-lg bg-primary px-3 py-2 text-sm text-primary-foreground disabled:opacity-40">+</button></div>
            <div className="mt-3 max-h-44 space-y-2 overflow-y-auto rounded-lg border border-border p-3">{tags.data?.filter((item) => item.is_active && (item.title.toLocaleLowerCase().startsWith(tagSearch.trim().toLocaleLowerCase()))).map((item) => <label key={item.id} className="flex cursor-pointer items-center gap-2 text-sm"><input type="checkbox" checked={form.tags.includes(item.id)} onChange={(event) => setForm((p) => ({ ...p, tags: event.target.checked ? [...p.tags, item.id] : p.tags.filter((id) => id !== item.id) }))} />{item.title}</label>)}</div>
             <Link to="/admin-taxonomies" className="mt-3 inline-flex text-xs text-primary hover:underline">مدیریت برچسب‌ها</Link>
          </section>
          <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
            <h2 className="mb-3 font-semibold">اطلاعات مقاله</h2>
            <dl className="space-y-3 text-sm">
              <div className="flex justify-between gap-3"><dt className="text-muted-foreground">تاریخ انتشار</dt><dd className="text-left">{article.data?.published_at ? new Intl.DateTimeFormat("fa-IR", { dateStyle: "medium", timeStyle: "short" }).format(new Date(article.data.published_at)) : "هنوز منتشر نشده"}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-muted-foreground">آخرین ویرایش</dt><dd className="text-left">{article.data?.updated_at ? new Intl.DateTimeFormat("fa-IR", { dateStyle: "medium", timeStyle: "short" }).format(new Date(article.data.updated_at)) : "پس از ذخیره"}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-muted-foreground">بازدید</dt><dd className="text-left">آمار ثبت نمی‌شود</dd></div>
            </dl>
            <label className="mb-2 mt-4 block text-sm font-medium">عنوان در URL (Slug)</label>
            <input value={slug} onChange={(event) => setSlug(event.target.value)} disabled={!permissions?.manage_roles} dir="ltr" className="w-full rounded-lg border border-border bg-background px-3 py-2 text-left text-sm disabled:opacity-70" placeholder="article-url-title" />
            <p className="mt-2 text-xs leading-5 text-muted-foreground">{permissions?.manage_roles ? "فقط مدیر محتوا می‌تواند این آدرس را تغییر دهد. برای تولید خودکار، خالی بگذارید." : "این آدرس فقط‌خواندنی است و توسط مدیر محتوا قابل ویرایش است."}</p>
          </section>
          <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
            <h2 className="mb-3 font-semibold">تصویر اصلی مقاله</h2>
            {coverImageUrl && <img src={coverImageUrl} alt="پیش‌نمایش تصویر اصلی مقاله" className="mb-3 aspect-video w-full rounded-lg object-cover" />}
            <input ref={coverImageInput} type="file" accept="image/*" className="hidden" disabled={uploading || saveMutation.isPending} onChange={(event) => { void handleImage(event.target.files?.[0], true); event.currentTarget.value = ""; }} />
            <button type="button" onClick={() => coverImageInput.current?.click()} disabled={uploading || saveMutation.isPending} className="w-full rounded-lg border border-border px-3 py-2 text-sm hover:bg-muted disabled:opacity-50">{uploading ? "در حال بارگذاری…" : coverImageUrl ? "تغییر تصویر اصلی" : "انتخاب تصویر اصلی"}</button>
            <label className="mb-2 mt-4 block text-sm font-medium">متن جایگزین تصویر</label>
            <input value={form.image_alt} onChange={(event) => field("image_alt", event.target.value)} className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm" placeholder="توضیح تصویر برای دسترس‌پذیری و سئو" />
            <p className="mt-2 text-xs leading-5 text-muted-foreground">تصویر اصلی به‌عنوان کاور مقاله استفاده می‌شود. حداکثر حجم تصویر ۵ مگابایت است.</p>
          </section>
        </aside>
      </div>
      <section className="mt-5 rounded-2xl border border-border bg-card p-5 shadow-sm">
        <h2 className="mb-4 font-semibold">عملیات مقاله</h2>
        <div className="flex flex-wrap items-end justify-start gap-3">
          {(isNew ? permissions?.create : permissions?.edit_own) && (isNew || !["published", "archived"].includes(article.data?.status ?? "")) && <button type="button" disabled={saveMutation.isPending || statusMutation.isPending || !form.title.trim()} onClick={() => void handleStatusAction("save_draft")} title="مقاله را به‌صورت پیش‌نویس ذخیره می‌کند و منتشر نمی‌کند." aria-label="ذخیره به‌عنوان پیش‌نویس" className="inline-flex items-center gap-2 rounded-xl border border-primary bg-primary/10 px-5 py-3 text-sm font-semibold text-primary transition-colors hover:bg-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50">{saveMutation.isPending || statusMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} ذخیره به‌عنوان پیش‌نویس</button>}
          {(isNew || !["review", "published", "archived"].includes(article.data?.status ?? "")) && (isNew ? permissions?.create : permissions?.edit_own) && <button type="button" disabled={saveMutation.isPending || statusMutation.isPending || !form.title.trim()} onClick={() => void handleStatusAction("submit_review")} className="rounded-xl border border-sky-500/30 bg-sky-500/5 px-4 py-3 text-sm font-semibold text-sky-700 transition-colors hover:border-sky-500/60 hover:bg-sky-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 disabled:opacity-50" title="مقاله را برای بررسی و تصمیم ویراستار به وضعیت در انتظار بررسی می‌برد." aria-label="ارسال برای بررسی">ارسال برای بررسی</button>}
          {!isNew && article.data?.status === "review" && permissions?.review && <>
            <button type="button" disabled={saveMutation.isPending || statusMutation.isPending} onClick={() => void handleStatusAction("approve")} title="بررسی مقاله را تأیید می‌کند و آن را برای انتشار آماده می‌سازد." aria-label="تأیید مقاله" className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-4 py-3 text-sm font-semibold text-emerald-700 transition-colors hover:border-emerald-500/60 hover:bg-emerald-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:opacity-50">تأیید مقاله</button>
            <button type="button" disabled={saveMutation.isPending || statusMutation.isPending} onClick={() => void handleStatusAction("reject")} title="مقاله را رد می‌کند و برای اصلاح به پیش‌نویس برمی‌گرداند." aria-label="رد مقاله" className="rounded-xl border border-destructive/40 px-4 py-3 text-sm font-semibold text-destructive transition-colors hover:bg-destructive/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-destructive disabled:opacity-50">رد مقاله</button>
          </>}
          {!isNew && article.data?.status === "published" && permissions?.publish && <button type="button" disabled={unpublishMutation.isPending} onClick={() => { if (window.confirm("انتشار این مقاله لغو شود؟")) unpublishMutation.mutate(); }} title="انتشار عمومی مقاله را لغو می‌کند." aria-label="لغو انتشار" className="rounded-xl border border-amber-500/40 px-4 py-3 text-sm font-semibold text-amber-700 transition-colors hover:bg-amber-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 disabled:opacity-50">لغو انتشار</button>}
          {!isNew && ["published", "archived"].includes(article.data?.status ?? "") && permissions?.edit_own && <button type="button" disabled={saveMutation.isPending || !form.title.trim()} onClick={() => { void saveMutation.mutateAsync().then(() => article.refetch()).catch((error) => setMessage(error instanceof Error ? error.message : "ذخیره تغییرات ناموفق بود.")); }} title="تغییرات مقاله را بدون تغییر وضعیت انتشار ذخیره می‌کند." aria-label="ذخیره تغییرات" className="rounded-xl border border-primary bg-primary/10 px-5 py-3 text-sm font-semibold text-primary hover:bg-primary/15 disabled:opacity-50">{saveMutation.isPending ? "در حال ذخیره…" : "ذخیره تغییرات"}</button>}
          {!isNew && (permissions?.delete || (article.data?.status === "draft" && permissions?.edit_own)) && <button type="button" disabled={deleteMutation.isPending} onClick={() => { if (window.confirm("این مقاله برای همیشه حذف شود؟")) deleteMutation.mutate(); }} title="مقاله را برای همیشه حذف می‌کند." aria-label="حذف مقاله" className="rounded-xl border border-destructive/40 px-4 py-3 text-sm font-semibold text-destructive transition-colors hover:bg-destructive/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-destructive disabled:opacity-50">حذف مقاله</button>}
          {permissions?.publish && (isNew || article.data?.status !== "published") && <>
            <label className="flex flex-col gap-2 rounded-xl border border-border bg-background p-3 text-xs font-medium text-muted-foreground">
              زمان انتشار (اختیاری)
              <input type="datetime-local" value={scheduledAt} onChange={(event) => setScheduledAt(event.target.value)} className="rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground" />
            </label>
            <button type="button" disabled={workflowMutation.isPending || saveMutation.isPending || statusMutation.isPending} onClick={() => void handlePublish()} title={scheduledAt ? "مقاله را در زمان انتخاب‌شده منتشر می‌کند." : "مقاله را همین حالا منتشر می‌کند."} aria-label={scheduledAt ? "زمان‌بندی انتشار" : "منتشر کردن"} className="rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50">{scheduledAt ? "زمان‌بندی انتشار" : "منتشر کردن"}</button>
          </>}
          {!permissions?.create && !permissions?.edit_own && !permissions?.publish && <p className="text-sm text-muted-foreground">نقش شما دسترسی ویرایش یا انتشار مقاله را ندارد.</p>}
        </div>
      </section>
    </div>
  </main>;
}
