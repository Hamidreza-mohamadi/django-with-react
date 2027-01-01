import { createServerFn } from "@tanstack/react-start";
import {
  getCookie,
  setCookie,
  deleteCookie,
} from "@tanstack/react-start/server";
import type {
  Article,
  ArticleComment,
  Category,
  LoginCredentials,
  Order,
  OrderQuote,
  Product,
  ProductComment,
  ProductFilterOptions,
  ProductFilters,
  ProductPage,
  PublicUser,
  RegisterCredentials,
  SiteSetting,
  User,
} from "./types";
import {
  mockArticles,
  mockProductComments,
  mockProducts,
  mockSiteSetting,
} from "./mock";

const API_BASE_URL = () =>
  process.env.DJANGO_API_BASE_URL || "http://localhost:8000/api/v1";
const USE_MOCK = () => !process.env.DJANGO_API_BASE_URL;

const ACCESS_COOKIE = "django_access_token";
const REFRESH_COOKIE = "django_refresh_token";
const VISITOR_COOKIE = "shop_visitor_id";
const ACCESS_MAX_AGE = 60 * 15;
const REFRESH_MAX_AGE = 60 * 60 * 24 * 30;

function cookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    maxAge,
    path: "/",
  };
}

function clearAuthCookies() {
  deleteCookie(ACCESS_COOKIE);
  deleteCookie(REFRESH_COOKIE);
}

function setAuthCookies(access: string, refresh?: string) {
  setCookie(ACCESS_COOKIE, access, cookieOptions(ACCESS_MAX_AGE));
  if (refresh) {
    setCookie(REFRESH_COOKIE, refresh, cookieOptions(REFRESH_MAX_AGE));
  }
}

type RefreshedTokens = { access: string; refresh?: string };
type RefreshCacheEntry = {
  expiresAt: number;
  promise: Promise<RefreshedTokens | null>;
};

// Refresh-token rotation can invalidate a token while another SSR request is
// trying to refresh with the same cookie. Reuse the result briefly for requests
// that arrived with that same (now rotated) cookie.
const refreshTokenCache = new Map<string, RefreshCacheEntry>();
const REFRESH_CACHE_TTL_MS = 120_000;

async function refreshAccessToken(): Promise<string | null> {
  const refresh = getCookie(REFRESH_COOKIE);
  if (!refresh) return null;

  const now = Date.now();
  for (const [token, entry] of refreshTokenCache) {
    if (entry.expiresAt <= now) refreshTokenCache.delete(token);
  }

  let entry = refreshTokenCache.get(refresh);
  if (!entry) {
    const promise = (async (): Promise<RefreshedTokens | null> => {
      const response = await fetch(`${API_BASE_URL()}/auth/token/refresh/`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh }),
      });

      if (!response.ok) return null;

      const result = (await response.json()) as {
        access?: string;
        refresh?: string;
      };
      if (!result.access) return null;
      return { access: result.access, refresh: result.refresh };
    })();

    // Do not expire an in-flight refresh: otherwise a slow response could
    // allow a second request to rotate the same refresh token concurrently.
    entry = { expiresAt: Number.POSITIVE_INFINITY, promise };
    refreshTokenCache.set(refresh, entry);
    void promise.then(
      () => {
        const currentEntry = refreshTokenCache.get(refresh);
        if (currentEntry?.promise === promise) {
          currentEntry.expiresAt = Date.now() + REFRESH_CACHE_TTL_MS;
        }
      },
      () => {
        if (refreshTokenCache.get(refresh)?.promise === promise) {
          refreshTokenCache.delete(refresh);
        }
      },
    );
    // Keep the process-local cache bounded if many distinct sessions refresh.
    if (refreshTokenCache.size > 500) {
      const oldestKey = refreshTokenCache.keys().next().value;
      if (oldestKey) refreshTokenCache.delete(oldestKey);
    }
  }

  const result = await entry.promise;
  if (!result) {
    clearAuthCookies();
    return null;
  }

  setAuthCookies(result.access, result.refresh);
  return result.access;
}

function formatApiError(error: Record<string, unknown>): string {
  const detail = error.detail ?? error.message ?? error.error;
  if (typeof detail === "string") return detail;

  const describe = (value: unknown): string => {
    if (Array.isArray(value)) return value.map(describe).filter(Boolean).join("، ");
    if (value && typeof value === "object") return Object.entries(value as Record<string, unknown>)
      .map(([key, nested]) => `${key}: ${describe(nested)}`).filter(Boolean).join("؛ ");
    return value == null ? "" : String(value);
  };
  const entries = Object.entries(error)
    .map(([field, value]) => `${field}: ${describe(value)}`)
    .filter(Boolean);
  return entries.length ? entries.join(" | ") : "درخواست ناموفق بود.";
}

async function djangoFetch<T>(
  path: string,
  options: RequestInit = {},
  retry = true,
  accessOverride?: string,
): Promise<T> {
  const headers = new Headers(options.headers);
  if (!(options.body instanceof FormData)) headers.set("Content-Type", "application/json");

  // A refreshed HttpOnly cookie is attached to the response and may not be
  // readable again during this same server-function invocation. Use the token
  // returned by refresh directly for the retry instead of re-reading the cookie.
  const access = accessOverride ?? getCookie(ACCESS_COOKIE);
  if (access) {
    headers.set("Authorization", `Bearer ${access}`);
  }

  const response = await fetch(`${API_BASE_URL()}${path}`, {
    ...options,
    headers,
  });

  if (response.status === 401 && retry) {
    const refreshed = await refreshAccessToken();
    if (refreshed) {
      return djangoFetch<T>(path, options, false, refreshed);
    }
    clearAuthCookies();
  }

  if (!response.ok) {
    const error = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    throw new Error(formatApiError(error));
  }

  if (response.status === 204) {
    return {} as T;
  }

  return response.json() as Promise<T>;
}

export const getProducts = createServerFn({ method: "GET" })
  .validator((data: ProductFilters = {}) => data)
  .handler(async ({ data }) => {
    // MOCK DATA — comment/remove this block when using Django.
    // if (USE_MOCK()) {
    //   let products = [...mockProducts];
    //   if (data.category) {
    //     products = products.filter(
    //       (product) => product.category?.slug === data.category,
    //     );
    //   }
    //   if (data.search) {
    //     const query = data.search.toLowerCase();
    //     products = products.filter(
    //       (product) =>
    //         product.name.toLowerCase().includes(query) ||
    //         product.description.toLowerCase().includes(query) ||
    //         (product.brand ?? "").toLowerCase().includes(query),
    //     );
    //   }
    //   if (data.brand?.length) {
    //     products = products.filter(
    //       (product) =>
    //         !!product.brand && data.brand!.includes(product.brand),
    //     );
    //   }
    //   if (data.color?.length) {
    //     products = products.filter((product) =>
    //       (product.colors ?? []).some((color) =>
    //         data.color!.includes(color),
    //       ),
    //     );
    //   }
    //   if (typeof data.min_price === "number") {
    //     products = products.filter(
    //       (product) => product.price >= data.min_price!,
    //     );
    //   }
    //   if (typeof data.max_price === "number") {
    //     products = products.filter(
    //       (product) => product.price <= data.max_price!,
    //     );
    //   }
    //   if (data.in_stock) {
    //     products = products.filter(
    //       (product) => product.stock > 0 && product.is_available,
    //     );
    //   }
    //   if (data.ordering === "price") {
    //     products.sort((a, b) => a.price - b.price);
    //   }
    //   if (data.ordering === "-price") {
    //     products.sort((a, b) => b.price - a.price);
    //   }
    //   return products;
    // }

    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(data)) {
      if (Array.isArray(value)) {
        if (value.length) params.set(key, value.map(String).join(","));
      } else if (value !== undefined) {
        params.set(key, String(value));
      }
    }
    return djangoFetch<ProductPage>(`/products/?${params.toString()}`);
  });

export const getProductFilterOptions = createServerFn({ method: "GET" })
  .validator((data: { category?: string } = {}) => data)
  .handler(async ({ data }): Promise<ProductFilterOptions> => {
    // MOCK DATA — comment/remove this block when using Django.
    // if (USE_MOCK()) {
    //   const products = data.category
    //     ? mockProducts.filter(
    //         (product) => product.category?.slug === data.category,
    //       )
    //     : mockProducts;
    //   return {
    //     brands: [
    //       ...new Set(
    //         products.map((product) => product.brand).filter(Boolean) as string[],
    //       ),
    //     ],
    //     colors: [
    //       ...new Set(products.flatMap((product) => product.colors ?? [])),
    //     ],
    //     max_price: Math.max(0, ...products.map((product) => product.price)),
    //   };
    // }

    return djangoFetch<ProductFilterOptions>(
      `/products/filters/${
        data.category
          ? `?category=${encodeURIComponent(data.category)}`
          : ""
      }`,
    );
  });

export const getProduct = createServerFn({ method: "GET" })
  .validator((data: { slug: string }) => data)
  .handler(async ({ data }) => {
    // MOCK DATA — comment/remove this block when using Django.
    // if (USE_MOCK()) {
    //   const product = mockProducts.find(
    //     (item) => item.slug === data.slug,
    //   );
    //   if (!product) throw new Error("Product not found");
    //   return product;
    // }
    let visitorId = getCookie(VISITOR_COOKIE);
    if (!visitorId) {
      visitorId = crypto.randomUUID();
      setCookie(VISITOR_COOKIE, visitorId, cookieOptions(60 * 60 * 24 * 365));
    }
    return djangoFetch<Product>(
      `/products/${encodeURIComponent(data.slug)}/`,
      { headers: { "X-Visitor-ID": visitorId } },
    );
  });

export const getCategories = createServerFn({ method: "GET" }).handler(
  async () => djangoFetch<Category[]>("/products/categories/"),
);

export const login = createServerFn({ method: "POST" })
  .validator((data: LoginCredentials) => data)
  .handler(async ({ data }) => {
    // MOCK DATA — comment/remove this block when using Django.
    // if (USE_MOCK()) {
    //   const user: User = {
    //     id: 1,
    //     username: data.username,
    //     email: `${data.username}@example.com`,
    //     first_name: "Demo",
    //     last_name: "User",
    //   };
    //   setAuthCookies("mock_access", "mock_refresh");
    //   return {
    //     user,
    //     token: "mock_access",
    //     access: "mock_access",
    //     refresh: "mock_refresh",
    //   };
    // }

    const response = await fetch(`${API_BASE_URL()}/auth/token/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    if (!response.ok) {
      throw new Error("نام کاربری یا رمز عبور نادرست است.");
    }

    const tokens = (await response.json()) as {
      access: string;
      refresh: string;
    };
    setAuthCookies(tokens.access, tokens.refresh);

    // The cookie is written to the response, so it is not guaranteed to be
    // visible to getCookie() again during this same server function call.
    // Send the access token explicitly for the immediate /me request.
    const userResponse = await fetch(`${API_BASE_URL()}/auth/me/`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${tokens.access}`,
      },
    });

    if (!userResponse.ok) {
      const error = (await userResponse.json().catch(() => ({}))) as Record<string, unknown>;
      throw new Error(formatApiError(error));
    }

    const user = (await userResponse.json()) as User;

    return {
      ...tokens,
      user,
    };
  });

export const register = createServerFn({ method: "POST" })
  .validator((data: RegisterCredentials) => data)
  .handler(async ({ data }) =>
    djangoFetch<{ detail: string }>("/auth/register/", {
      method: "POST",
      body: JSON.stringify(data),
    }, false),
  );

export const getCurrentUser = createServerFn({ method: "GET" }).handler(
  async () => {
    // MOCK DATA — comment/remove this block when using Django.
    // if (USE_MOCK()) {
    //   return getCookie(ACCESS_COOKIE) || getCookie(REFRESH_COOKIE)
    //     ? ({
    //         id: 1,
    //         username: "demo",
    //         email: "demo@example.com",
    //         first_name: "Demo",
    //         last_name: "User",
    //       } as User)
    //     : null;
    // }

    if (!getCookie(ACCESS_COOKIE) && !getCookie(REFRESH_COOKIE)) {
      return null;
    }

    try {
      return await djangoFetch<User>("/auth/me/");
    } catch (error) {
      // djangoFetch/refreshAccessToken clears cookies only when the refresh token
      // is rejected. Keep tokens when the API is temporarily unreachable so a
      // transient network failure does not silently sign the user out.
      if (!getCookie(ACCESS_COOKIE) && !getCookie(REFRESH_COOKIE)) {
        return null;
      }
      throw error;
    }
  },
);

export const logout = createServerFn({ method: "POST" }).handler(async () => {
  const refresh = getCookie(REFRESH_COOKIE);

  try {
    await fetch(`${API_BASE_URL()}/auth/logout/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(refresh ? { refresh } : {}),
    });
  } finally {
    clearAuthCookies();
  }

  return { success: true };
});

export const getOrders = createServerFn({ method: "GET" }).handler(async () => {
  return djangoFetch<Order[]>("/orders/");
});

export const getOrderQuote = createServerFn({ method: "POST" })
  .validator((data: { items: { variant_id: number; quantity: number }[] }) => data)
  .handler(async ({ data }) =>
    djangoFetch<OrderQuote>("/orders/quote/", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  );

export const cancelOrder = createServerFn({ method: "POST" })
  .validator((data: { orderId: number }) => data)
  .handler(async ({ data }) =>
    djangoFetch<Order>(`/orders/${data.orderId}/cancel/`, { method: "POST" }),
  );

export const simulateOrderPayment = createServerFn({ method: "POST" })
  .validator((data: { orderId: number }) => data)
  .handler(async ({ data }) =>
    djangoFetch<Order>(`/orders/${data.orderId}/simulate-payment/`, { method: "POST" }),
  );

export const createOrder = createServerFn({ method: "POST" })
  .validator(
    (data: {
      items: { variant_id: number; quantity: number }[];
      shipping_address: { province?: string; city: string; postal_code: string; exact_address: string; phone: string };
    }) => data,
  )
  .handler(async ({ data }) =>
    djangoFetch<Order>("/orders/", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  );

export const getArticles = createServerFn({ method: "GET" })
  .validator((data: { category?: string; search?: string } = {}) => data)
  .handler(async ({ data }) => {
    // MOCK DATA — comment/remove this block when using Django.
    // if (USE_MOCK()) {
    //   let articles = mockArticles.filter((article) => article.is_published);
    //   if (data.search) {
    //     const query = data.search.toLowerCase();
    //     articles = articles.filter(
    //       (article) =>
    //         article.title.toLowerCase().includes(query) ||
    //         article.short_description.toLowerCase().includes(query),
    //     );
    //   }
    //   return articles;
    // }
    const params = new URLSearchParams();
    if (data.category) params.set("category", data.category);
    if (data.search) params.set("search", data.search);
    const result = await djangoFetch<Article[] | { count: number; next: string | null; previous: string | null; results: Article[] }>(
      `/articles/list/?${params.toString()}`,
    );
    return Array.isArray(result) ? result : result.results ?? [];
  });

export const getArticle = createServerFn({ method: "GET" })
  .validator((data: { slug: string }) => data)
  .handler(async ({ data }) => {
    // MOCK DATA — comment/remove this block when using Django.
    // if (USE_MOCK()) {
    //   const article = mockArticles.find((item) => item.slug === data.slug);
    //   if (!article) throw new Error("Article not found");
    //   return article;
    // }
    return djangoFetch<Article>(
      `/articles/${encodeURIComponent(data.slug)}/`,
    );
  });

export const getArticleComments = createServerFn({ method: "GET" })
  .validator((data: { slug: string }) => data)
  .handler(async ({ data }) =>
    djangoFetch<ArticleComment[]>(
      `/articles/comments/${encodeURIComponent(data.slug)}/`,
    ),
  );

export const reportArticleComment = createServerFn({ method: "POST" })
  .validator((data: { commentId: number; reason?: string }) => data)
  .handler(async ({ data }) => djangoFetch<{ id: number; detail: string }>(`/articles/comments/${data.commentId}/report/`, { method: "POST", body: JSON.stringify({ reason: data.reason ?? "" }) }));

export const createArticleComment = createServerFn({ method: "POST" })
  .validator((data: { slug: string; text: string; parent?: number | null }) => data)
  .handler(async ({ data }) =>
    djangoFetch<{ id: number; status: "pending"; detail: string }>(
      `/articles/comments/${encodeURIComponent(data.slug)}/`,
      {
        method: "POST",
        body: JSON.stringify({ text: data.text, parent: data.parent ?? null }),
      },
    ),
  );

export const getProductComments = createServerFn({ method: "GET" })
  .validator((data: { productId: number }) => data)
  .handler(async ({ data }) =>
    djangoFetch<ProductComment[]>(
      `/products/${data.productId}/comments/`,
    ),
  );

export const createProductComment = createServerFn({ method: "POST" })
  .validator(
    (data: {
      product: number;
      text: string;
      rate: number | null;
      parent?: number | null;
    }) => data,
  )
  .handler(async ({ data }) =>
    djangoFetch<ProductComment>(
      `/products/${data.product}/comments/`,
      {
        method: "POST",
        body: JSON.stringify(data),
      },
    ),
  );

export const getSiteSetting = createServerFn({ method: "GET" }).handler(
  async () => {
    // MOCK DATA — comment/remove this block when using Django.
//    return USE_MOCK()
//      ? mockSiteSetting
//      : 
	    return djangoFetch<SiteSetting>("/about/");
  },
);

export const getSiteSettings = getSiteSetting;



// export const submitContactUs = createServerFn({ method: "POST" })
//   .validator((data: { name: string; email: string; message: string }) => data)
//   .handler(async ({ data }) => {
//     return djangoFetch<{ detail: string }>("/about/contact-us/", {
//       method: "POST",
//       body: JSON.stringify(data),
//     });
//   });

export const activateAccount = createServerFn({ method: "GET" })
  .validator((data: { code: string }) => data)
  .handler(async ({ data }) =>
    djangoFetch<{ detail: string }>(`/auth/active-account/${encodeURIComponent(data.code)}/`, {}, false),
  );

export const requestPasswordReset = createServerFn({ method: "POST" })
  .validator((data: { email: string }) => data)
  .handler(async ({ data }) =>
    djangoFetch<{ detail: string }>("/auth/forget-pass/", {
      method: "POST",
      body: JSON.stringify(data),
    }, false),
  );

export const resetPassword = createServerFn({ method: "POST" })
  .validator((data: { code: string; new_password: string; confirm_password: string }) => data)
  .handler(async ({ data }) =>
    djangoFetch<{ detail: string }>(`/auth/rewrite-pass/${encodeURIComponent(data.code)}/`, {
      method: "POST",
      body: JSON.stringify({ new_password: data.new_password, confirm_password: data.confirm_password }),
    }, false),
  );

export const changePassword = createServerFn({ method: "POST" })
  .validator((data: { old_password: string; new_password: string; confirm_password: string }) => data)
  .handler(async ({ data }) =>
    djangoFetch<{ detail: string }>("/auth/change-pass/", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  );

export const updateProfile = createServerFn({ method: "POST" })
  .validator((data: { username: string; first_name: string; last_name: string; about_user: string; avatarData?: string; avatarName?: string; avatarType?: string }) => data)
  .handler(async ({ data }) => {
    const form = new FormData();
    form.set("username", data.username);
    form.set("first_name", data.first_name);
    form.set("last_name", data.last_name);
    form.set("about_user", data.about_user);
    if (data.avatarData) {
      const bytes = Uint8Array.from(atob(data.avatarData.split(",")[1] ?? ""), (char) => char.charCodeAt(0));
      form.set("avatar", new Blob([bytes], { type: data.avatarType || "application/octet-stream" }), data.avatarName || "avatar");
    }
    const access = getCookie(ACCESS_COOKIE);
    const response = await fetch(`${API_BASE_URL()}/auth/edit-profile/`, {
      method: "PATCH",
      headers: access ? { Authorization: `Bearer ${access}` } : {},
      body: form,
    });
    if (!response.ok) {
      const error = await response.json().catch(() => ({})) as Record<string, unknown>;
      throw new Error(formatApiError(error));
    }
    return response.json() as Promise<User>;
  });


export const getFavorites = createServerFn({ method: "GET" }).handler(
  async () => djangoFetch<Product[]>("/products/favorites/"),
);

export const addFavorite = createServerFn({ method: "POST" })
  .validator((data: { productId: number }) => data)
  .handler(async ({ data }) =>
    djangoFetch<Product>("/products/favorites/", {
      method: "POST",
      body: JSON.stringify({ product_id: data.productId }),
    }),
  );

export const removeFavorite = createServerFn({ method: "POST" })
  .validator((data: { productId: number }) => data)
  .handler(async ({ data }) =>
    djangoFetch<{}>(`/products/favorites/?product_id=${data.productId}`, {
      method: "DELETE",
    }),
  );


export const getPublicProfile = createServerFn({ method: "GET" })
  .validator((data: { username: string }) => data)
  .handler(async ({ data }) =>
    djangoFetch<PublicUser>(`/auth/users/${encodeURIComponent(data.username)}/`, {}, false),
  );


export interface ManagedArticle {
  id: number;
  title: string;
  slug: string;
  short_description: string;
  status: "draft" | "review" | "approved" | "published" | "archived";
  scheduled_at: string | null;
  published_at: string | null;
  created_at: string;
  updated_at: string;
  author: { id: number; username: string };
}

export interface ManagedArticleComment {
  id: number;
  article: number;
  article_title: string;
  article_slug: string;
  text: string;
  is_deleted?: boolean;
  status: "pending" | "approved" | "rejected";
  create_date: string;
  parent: number | null;
  parent_user: { id: number; username: string; first_name?: string; last_name?: string } | null;
  user: { id: number; username: string; first_name?: string; last_name?: string; avatar?: string | null };
  replies: ManagedArticleComment[];
}

export interface ManagedArticleCommentReport {
  id: number; comment: number; comment_text: string; comment_status: "pending" | "approved" | "rejected"; comment_is_deleted: boolean; comment_user: string; article_title: string; article_slug: string; reporter: { id: number; username: string; first_name?: string; last_name?: string }; reason: string; status: "pending" | "reviewed" | "dismissed"; created_at: string; reviewed_at: string | null;
}
export interface ManagedArticleCommentReportsPage { count: number; next: string | null; previous: string | null; results: ManagedArticleCommentReport[]; }

export const getArticleCommentReports = createServerFn({ method: "GET" })
  .validator((data: { page?: number; status?: "pending" | "reviewed" | "dismissed" | "all"; search?: string }) => data)
  .handler(async ({ data }) => { const params = new URLSearchParams(); if (data.page) params.set("page", String(data.page)); if (data.status) params.set("status", data.status); if (data.search) params.set("search", data.search); return djangoFetch<ManagedArticleCommentReportsPage>(`/articles/manage/comment-reports/?${params.toString()}`); });
export const updateArticleCommentReport = createServerFn({ method: "POST" })
  .validator((data: { reportId: number; status: "pending" | "reviewed" | "dismissed" }) => data)
  .handler(async ({ data }) => djangoFetch<ManagedArticleCommentReport>(`/articles/manage/comment-reports/${data.reportId}/`, { method: "PATCH", body: JSON.stringify({ status: data.status }) }));

export interface ManagedArticleCommentsPage {
  count: number;
  next: string | null;
  previous: string | null;
  results: ManagedArticleComment[];
  stats: { pending: number; approved: number; rejected: number; deleted: number; total: number };
}

export const getManagedArticles = createServerFn({ method: "GET" }).handler(
  async () => djangoFetch<ManagedArticle[]>("/articles/manage/"),
);

export const getManagedArticleComments = createServerFn({ method: "GET" })
  .validator((data: { page?: number; page_size?: number; status?: "pending" | "approved" | "rejected" | "deleted" | "all"; search?: string; article?: number }) => data)
  .handler(async ({ data }) => {
    const params = new URLSearchParams();
    if (data.page) params.set("page", String(data.page));
    if (data.page_size) params.set("page_size", String(data.page_size));
    if (data.status && data.status !== "all") params.set("status", data.status);
    if (data.search) params.set("search", data.search);
    if (data.article) params.set("article", String(data.article));
    return djangoFetch<ManagedArticleCommentsPage>(`/articles/manage/comments/?${params.toString()}`);
  });

export const getPendingArticleComments = createServerFn({ method: "GET" }).handler(
  async () => djangoFetch<ManagedArticleCommentsPage>("/articles/manage/comments/"),
);


export interface ArticleCategoryOption {
  id: number;
  title: string;
  slug: string;
  parent: number | null;
  is_active: boolean;
}
export interface ArticleTagOption {
  id: number;
  title: string;
  slug: string;
  is_active: boolean;
}
export interface ManagedArticleDetail extends ManagedArticle {
  content: string;
  content_json: Record<string, unknown> | null;
  image: string | null;
  image_alt: string;
  category: number[];
  tags: number[];
  meta_title: string;
  meta_description: string;
}
export interface ManagedArticleInput {
  title: string;
  short_description: string;
  content: string;
  content_json: Record<string, unknown>;
  category: number[];
  tags: number[];
  meta_title: string;
  meta_description: string;
  image_alt: string;
  slug?: string;
}
export const getManagedArticle = createServerFn({ method: "GET" })
  .validator((data: { articleId: number }) => data)
  .handler(async ({ data }) => djangoFetch<ManagedArticleDetail>(`/articles/manage/${data.articleId}/`));

export const getArticleCategories = createServerFn({ method: "GET" }).handler(
  async () => djangoFetch<ArticleCategoryOption[]>("/articles/manage/categories/"),
);
export const getArticleTags = createServerFn({ method: "GET" }).handler(
  async () => djangoFetch<ArticleTagOption[]>("/articles/manage/tags/"),
);
export const createArticleCategory = createServerFn({ method: "POST" })
  .validator((data: { title: string }) => data)
  .handler(async ({ data }) => djangoFetch<ArticleCategoryOption>("/articles/manage/categories/", { method: "POST", body: JSON.stringify(data) }));
export const createArticleTag = createServerFn({ method: "POST" })
  .validator((data: { title: string }) => data)
  .handler(async ({ data }) => djangoFetch<ArticleTagOption>("/articles/manage/tags/", { method: "POST", body: JSON.stringify(data) }));

export const createManagedArticle = createServerFn({ method: "POST" })
  .validator((data: ManagedArticleInput) => data)
  .handler(async ({ data }) => djangoFetch<ManagedArticleDetail>("/articles/manage/", {
    method: "POST", body: JSON.stringify(data),
  }));
export const updateManagedArticle = createServerFn({ method: "POST" })
  .validator((data: ManagedArticleInput & { articleId: number }) => data)
  .handler(async ({ data }) => {
    const { articleId, ...payload } = data;
    return djangoFetch<ManagedArticleDetail>(`/articles/manage/${articleId}/`, {
      method: "PATCH", body: JSON.stringify(payload),
    });
  });
export const uploadManagedArticleImage = createServerFn({ method: "POST" })
  .validator((data: { articleId: number; fileName: string; mimeType: string; base64: string; altText: string; isCover?: boolean }) => data)
  .handler(async ({ data }) => {
    const bytes = Uint8Array.from(atob(data.base64), (char) => char.charCodeAt(0));
    const form = new FormData();
    form.set("image", new Blob([bytes], { type: data.mimeType }), data.fileName);
    form.set("alt_text", data.altText);
    if (data.isCover) form.set("is_cover", "true");
    const send = async (access?: string) => fetch(`${API_BASE_URL()}/articles/manage/${data.articleId}/images/`, {
      method: "POST",
      headers: access ? { Authorization: `Bearer ${access}` } : {},
      body: form,
    });
    let response = await send(getCookie(ACCESS_COOKIE));
    if (response.status === 401) {
      const refreshed = await refreshAccessToken();
      if (refreshed) response = await send(refreshed);
      else clearAuthCookies();
    }
    if (!response.ok) {
      const error = await response.json().catch(() => ({})) as Record<string, unknown>;
      throw new Error(formatApiError(error));
    }
    return response.json() as Promise<{ id: number; url: string; alt_text: string; created_at: string }>;
  });


export interface ArticleCmsCapabilities {
  permissions: {
    create: boolean; edit_own: boolean; view_all: boolean;
    publish: boolean; review: boolean; delete: boolean; moderate_comments: boolean;
    manage_roles: boolean; is_superuser: boolean; is_admin: boolean;
  };
  groups: string[];
}
export interface CmsManagedUser {
  id: number;
  username: string;
  email: string;
  first_name: string;
  last_name: string;
  is_active: boolean;
  is_blocked: boolean;
  blocked_until: string | null;
  block_reason: string;
  is_admin: boolean;
  is_superuser: boolean;
  manage_users: boolean;
  manage_comments: boolean;
  date_joined: string;
  last_login: string | null;
  groups: { id: number; name: string }[];
  permissions: { id: number; codename: string; name: string }[];
  effective_permissions: string[];
}
export interface CmsRoleOption { id: number; name: string }
export interface CmsPermissionOption { id: number; codename: string; name: string }
export interface CmsUsersPage {
  count: number;
  next: string | null;
  previous: string | null;
  results: CmsManagedUser[];
  roles: CmsRoleOption[];
  role: string;
}
export interface CmsUserHistoryPage {
  count: number;
  next: string | null;
  previous: string | null;
  results: { id: number; actor: string; action: string; message: string; created_at: string }[];
}
export interface CmsUserDetailResponse {
  user: CmsManagedUser;
  history: CmsUserHistoryPage;
}
export const getCmsUsers = createServerFn({ method: "GET" })
  .validator((data: { search?: string; role: string; page?: number }) => data)
  .handler(async ({ data }) => {
    const params = new URLSearchParams({ role: data.role });
    if (data.page) params.set("page", String(data.page));
    if (data.search?.trim()) params.set("search", data.search.trim());
    return djangoFetch<CmsUsersPage>(`/articles/manage/users/?${params.toString()}`);
  });
export const getCmsUserDetail = createServerFn({ method: "GET" })
  .validator((data: { userId: number; historyPage?: number }) => data)
  .handler(async ({ data }) => {
    const params = new URLSearchParams();
    if (data.historyPage) params.set("page", String(data.historyPage));
    const query = params.toString();
    return djangoFetch<CmsUserDetailResponse>(`/articles/manage/users/${data.userId}/${query ? `?${query}` : ""}`);
  });
export const updateCmsUser = createServerFn({ method: "POST" })
  .validator((data: { userId: number; role: number | null; first_name: string; last_name: string; email: string; is_superuser?: boolean; is_admin?: boolean; manage_users?: boolean; manage_comments?: boolean; new_password?: string; is_blocked?: boolean; blocked_until?: string | null; block_reason?: string }) => data)
  .handler(async ({ data }) => djangoFetch<CmsManagedUser>(`/articles/manage/users/${data.userId}/`, {
    method: "PATCH",
    body: JSON.stringify({
      role: data.role, first_name: data.first_name, last_name: data.last_name, email: data.email,
      ...(data.is_superuser === undefined ? {} : { is_superuser: data.is_superuser }),
      ...(data.is_admin === undefined ? {} : { is_admin: data.is_admin }),
      ...(data.manage_users === undefined ? {} : { manage_users: data.manage_users }),
      ...(data.manage_comments === undefined ? {} : { manage_comments: data.manage_comments }),
      ...(data.new_password ? { new_password: data.new_password } : {}),
      ...(data.is_blocked === undefined ? {} : { is_blocked: data.is_blocked }),
      ...(data.blocked_until === undefined ? {} : { blocked_until: data.blocked_until }),
      ...(data.block_reason === undefined ? {} : { block_reason: data.block_reason }),
    }),
  }));

export const getArticleCmsCapabilities = createServerFn({ method: "GET" }).handler(
  async () => djangoFetch<ArticleCmsCapabilities>("/articles/manage/capabilities/"),
);
export const updateManagedArticleWorkflow = createServerFn({ method: "POST" })
  .validator((data: { articleId: number; action: "save_draft" | "submit_review" | "approve" | "reject" }) => data)
  .handler(async ({ data }) => djangoFetch<ManagedArticleDetail>(`/articles/manage/${data.articleId}/workflow/`, {
    method: "POST", body: JSON.stringify({ action: data.action }),
  }));
export const publishManagedArticle = createServerFn({ method: "POST" })
  .validator((data: { articleId: number; scheduled_at?: string }) => data)
  .handler(async ({ data }) => djangoFetch<ManagedArticleDetail>(`/articles/publish/${data.articleId}/`, { method: "POST", body: JSON.stringify(data.scheduled_at ? { scheduled_at: data.scheduled_at } : {}) }));
export const moderateArticleComment = createServerFn({ method: "POST" })
  .validator((data: { commentId: number; status?: "pending" | "approved" | "rejected"; is_deleted?: boolean }) => data)
  .handler(async ({ data }) => djangoFetch<ManagedArticleComment>(`/articles/manage/comments/${data.commentId}/`, { method: "PATCH", body: JSON.stringify({ status: data.status, is_deleted: data.is_deleted }) }));

export const unpublishManagedArticle = createServerFn({ method: "POST" })
  .validator((data: { articleId: number }) => data)
  .handler(async ({ data }) => djangoFetch<ManagedArticleDetail>(`/articles/publish/${data.articleId}/unpublish/`, { method: "POST" }));
export const deleteManagedArticle = createServerFn({ method: "POST" })
  .validator((data: { articleId: number }) => data)
  .handler(async ({ data }) => djangoFetch<void>(`/articles/manage/${data.articleId}/delete/`, { method: "DELETE" }));
export const deleteArticleComment = createServerFn({ method: "POST" })
  .validator((data: { commentId: number; cascade?: boolean }) => data)
  .handler(async ({ data }) => djangoFetch<void>(`/articles/manage/comments/${data.commentId}/${data.cascade ? "?cascade=true" : ""}`, { method: "DELETE" }));

export const deleteArticleCategory = createServerFn({ method: "POST" })
  .validator((data: { categoryId: number }) => data)
  .handler(async ({ data }) => djangoFetch<void>(`/articles/manage/categories/${data.categoryId}/`, { method: "DELETE" }));
export const deleteArticleTag = createServerFn({ method: "POST" })
  .validator((data: { tagId: number }) => data)
  .handler(async ({ data }) => djangoFetch<void>(`/articles/manage/tags/${data.tagId}/`, { method: "DELETE" }));


export interface ManagedProductRow {
  id: number;
  title: string;
  slug: string;
  image: string | null;
  categories: { id: number; title: string }[];
  brand: string | null;
  price: number | null;
  stock: number;
  sku: string | null;
  variants_count: number;
  is_active: boolean;
  created_date: string;
}
export interface ManagedProductsPage {
  count: number;
  next: string | null;
  previous: string | null;
  results: ManagedProductRow[];
  stats: { total: number; active: number; inactive: number; low_stock: number; out_of_stock: number };
  categories: { id: number; title: string }[];
  brands: { id: number; title: string }[];
}
export const getManagedProducts = createServerFn({ method: "GET" })
  .validator((data: { page?: number; page_size?: number; search?: string; status?: string; category?: string; brand?: string; ordering?: string }) => data)
  .handler(async ({ data }) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(data)) {
      if (value !== undefined && value !== "") params.set(key, String(value));
    }
    return djangoFetch<ManagedProductsPage>(`/products/manage/?${params.toString()}`);
  });


export interface ManagedProductVariant {
  id?: number;
  title: string;
  sku: string;
  price: number;
  inventory: number;
  is_active: boolean;
  attribute_values: number[];
}
export interface ManagedProductDetail {
  id?: number;
  title: string;
  description: string;
  slug: string;
  is_active: boolean;
  brand: number | null;
  category_ids: number[];
  product_attribute_ids: number[];
  image_url: string | null;
  gallery_images: { id: number; url: string }[];
  variants: ManagedProductVariant[];
  views_count?: number;
  favorites_count?: number;
  purchases_count?: number;
  average_rating?: number | null;
  created_date?: string;
}
export const getManagedProduct = createServerFn({ method: "GET" })
  .validator((data: { productId: number }) => data)
  .handler(async ({ data }) => djangoFetch<ManagedProductDetail>(`/products/manage/${data.productId}/`));
export const saveManagedProduct = createServerFn({ method: "POST" })
  .validator((data: ManagedProductDetail) => data)
  .handler(async ({ data }) => djangoFetch<ManagedProductDetail>(
    data.id ? `/products/manage/${data.id}/` : "/products/manage/",
    { method: data.id ? "PATCH" : "POST", body: JSON.stringify(data) },
  ));

export interface ProductAdminOptions {
  brands: { id: number; title: string }[];
  categories: { id: number; title: string; parent: number | null; slug: string; about: string; is_active: boolean; attribute_ids: number[] }[];
  attributes: { id: number; title: string }[];
  attribute_values: { id: number; attribute_id: number; attribute__title: string; value: string }[];
}
export const getProductAdminOptions = createServerFn({ method: "GET" }).handler(
  async () => djangoFetch<ProductAdminOptions>("/products/manage/options/"),
);
export const getCategoryManagerOptions = createServerFn({ method: "GET" }).handler(
  async () => djangoFetch<{
    brands: { id: number; title: string; url: string; about: string; is_active: boolean }[];
    categories: {
      id: number; title: string; parent: number | null; slug: string;
      about: string; is_active: boolean; attribute_ids: number[];
      attribute_titles: { id: number; title: string }[];
    }[];
    attributes: { id: number; title: string }[];
    attribute_values: { id: number; attribute_id: number; attribute__title: string; value: string }[];
  }>("/products/manage/options/?light=1"),
);

export const searchProductAdminAttributes = createServerFn({ method: "GET" })
  .validator((data: { search: string; limit?: number }) => data)
  .handler(async ({ data }) => {
    const params = new URLSearchParams({
      search: data.search,
      limit: String(data.limit ?? 20),
    });
    return djangoFetch<{ results: { id: number; title: string }[] }>(
      `/products/manage/options/attributes/?${params.toString()}`,
    );
  });

export const deleteProductAdminCategory = createServerFn({ method: "POST" })
  .validator((data: { categoryId: number }) => data)
  .handler(async ({ data }) => djangoFetch<void>(
    `/products/manage/options/categories/${data.categoryId}/`,
    { method: "DELETE" },
  ));

export const deleteProductAdminBrand = createServerFn({ method: "POST" })
  .validator((data: { brandId: number }) => data)
  .handler(async ({ data }) => djangoFetch<void>(`/products/manage/options/brands/${data.brandId}/`, { method: "DELETE" }));

export const deleteProductAdminAttribute = createServerFn({ method: "POST" })
  .validator((data: { attributeId: number }) => data)
  .handler(async ({ data }) => djangoFetch<void>(`/products/manage/options/attributes/${data.attributeId}/`, { method: "DELETE" }));

export const deleteProductAdminAttributeValue = createServerFn({ method: "POST" })
  .validator((data: { valueId: number }) => data)
  .handler(async ({ data }) => djangoFetch<void>(`/products/manage/options/attribute-values/${data.valueId}/`, { method: "DELETE" }));

export const createProductAdminOption = createServerFn({ method: "POST" })
  .validator((data: { kind: "brand" | "category" | "attribute" | "attribute_value" | "assign_attribute" | "unassign_attribute" | "update_category" | "update_brand" | "update_attribute" | "update_attribute_value"; title?: string; value?: string; attribute_id?: number; attribute_value_id?: number; category_ids?: number[]; category_id?: number; brand_id?: number; parent_id?: number | null; slug?: string; url?: string; about?: string; is_active?: boolean; attribute_ids?: number[] }) => data)
  .handler(async ({ data }) => djangoFetch<Record<string, unknown>>("/products/manage/options/", {
    method: "POST", body: JSON.stringify(data),
  }));
export const uploadManagedProductImage = createServerFn({ method: "POST" })
  .validator((data: { productId: number; fileName: string; mimeType: string; base64: string }) => data)
  .handler(async ({ data }) => {
    const bytes = Uint8Array.from(atob(data.base64), (char) => char.charCodeAt(0));
    const form = new FormData();
    form.set("image", new Blob([bytes], { type: data.mimeType }), data.fileName);
    const access = getCookie(ACCESS_COOKIE);
    const response = await fetch(`${API_BASE_URL()}/products/manage/${data.productId}/image/`, {
      method: "POST", headers: access ? { Authorization: `Bearer ${access}` } : {}, body: form,
    });
    if (!response.ok) {
      const error = await response.json().catch(() => ({})) as Record<string, unknown>;
      throw new Error(formatApiError(error));
    }
    return response.json() as Promise<{ image_url: string }>;
  });


export const uploadManagedProductGalleryImage = createServerFn({ method: "POST" })
  .validator((data: { productId: number; fileName: string; mimeType: string; base64: string }) => data)
  .handler(async ({ data }) => {
    const bytes = Uint8Array.from(atob(data.base64), (char) => char.charCodeAt(0));
    const form = new FormData();
    form.set("image", new Blob([bytes], { type: data.mimeType }), data.fileName);
    const send = async (access?: string) => fetch(`${API_BASE_URL()}/products/manage/${data.productId}/images/`, {
      method: "POST", headers: access ? { Authorization: `Bearer ${access}` } : {}, body: form,
    });
    let response = await send(getCookie(ACCESS_COOKIE));
    if (response.status === 401) {
      const refreshed = await refreshAccessToken();
      if (refreshed) response = await send(refreshed);
      else clearAuthCookies();
    }
    if (!response.ok) {
      const error = await response.json().catch(() => ({})) as Record<string, unknown>;
      throw new Error(formatApiError(error));
    }
    return response.json() as Promise<{ id: number; url: string }>;
  });

export const deleteManagedProductGalleryImage = createServerFn({ method: "POST" })
  .validator((data: { productId: number; imageId: number }) => data)
  .handler(async ({ data }) => {
    const send = async (access?: string) => fetch(`${API_BASE_URL()}/products/manage/${data.productId}/images/${data.imageId}/`, {
      method: "DELETE", headers: access ? { Authorization: `Bearer ${access}` } : {},
    });
    let response = await send(getCookie(ACCESS_COOKIE));
    if (response.status === 401) {
      const refreshed = await refreshAccessToken();
      if (refreshed) response = await send(refreshed);
      else clearAuthCookies();
    }
    if (!response.ok) {
      const error = await response.json().catch(() => ({})) as Record<string, unknown>;
      throw new Error(formatApiError(error));
    }
  });


export interface ManagedProductCommentReport {
  id: number;
  comment: number;
  comment_text: string;
  comment_status: "pending" | "approved" | "rejected";
  comment_is_deleted: boolean;
  comment_user: string;
  product_title: string;
  product_slug: string;
  reporter: { id: number; username: string; first_name?: string; last_name?: string };
  reason: string;
  status: "pending" | "reviewed" | "dismissed";
  created_at: string;
  reviewed_at: string | null;
}
export interface ManagedProductCommentReportsPage {
  count: number;
  next: string | null;
  previous: string | null;
  results: ManagedProductCommentReport[];
}
export const reportProductComment = createServerFn({ method: "POST" })
  .validator((data: { commentId: number; reason?: string }) => data)
  .handler(async ({ data }) => djangoFetch<{ id: number; detail: string }>(`/products/comments/${data.commentId}/report/`, { method: "POST", body: JSON.stringify({ reason: data.reason ?? "" }) }));
export const getProductCommentReports = createServerFn({ method: "GET" })
  .validator((data: { page?: number; status?: "pending" | "reviewed" | "dismissed" | "all"; search?: string }) => data)
  .handler(async ({ data }) => {
    const params = new URLSearchParams();
    if (data.page) params.set("page", String(data.page));
    if (data.status) params.set("status", data.status);
    if (data.search) params.set("search", data.search);
    return djangoFetch<ManagedProductCommentReportsPage>(`/products/manage/comment-reports/?${params.toString()}`);
  });
export const updateProductCommentReport = createServerFn({ method: "POST" })
  .validator((data: { reportId: number; status: "pending" | "reviewed" | "dismissed" }) => data)
  .handler(async ({ data }) => djangoFetch<ManagedProductCommentReport>(`/products/manage/comment-reports/${data.reportId}/`, { method: "PATCH", body: JSON.stringify({ status: data.status }) }));

export interface ManagedProductComment {
  id: number;
  product: number;
  product_title: string;
  product_slug: string;
  text: string;
  is_deleted?: boolean;
  status: "pending" | "approved" | "rejected";
  is_approved: boolean;
  rate: number | null;
  parent: number | null;
  parent_user: { id: number; username: string; first_name?: string; last_name?: string } | null;
  create_date: string;
  user: { id: number; username: string; first_name: string; last_name: string };
  replies: ManagedProductComment[];
}
export interface ManagedProductCommentsPage {
  count: number;
  next: string | null;
  previous: string | null;
  results: ManagedProductComment[];
  stats: { pending: number; approved: number; rejected: number; deleted: number; total: number; rated: number };
  products: { id: number; title: string }[];
}
export const getManagedProductComments = createServerFn({ method: "GET" })
  .validator((data: { page?: number; page_size?: number; search?: string; status?: "all" | "pending" | "approved" | "rejected" | "deleted"; product?: number }) => data)
  .handler(async ({ data }) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(data)) if (value !== undefined && value !== "") params.set(key, String(value));
    return djangoFetch<ManagedProductCommentsPage>(`/products/manage/comments/?${params.toString()}`);
  });
export const moderateProductComment = createServerFn({ method: "POST" })
  .validator((data: { commentId: number; status?: "pending" | "approved" | "rejected"; is_deleted?: boolean }) => data)
  .handler(async ({ data }) => djangoFetch<ManagedProductComment>(`/products/manage/comments/${data.commentId}/`, { method: "PATCH", body: JSON.stringify({ status: data.status, is_deleted: data.is_deleted }) }));
export const deleteManagedProductComment = createServerFn({ method: "POST" })
  .validator((data: { commentId: number }) => data)
  .handler(async ({ data }) => djangoFetch<void>(`/products/manage/comments/${data.commentId}/`, { method: "DELETE" }));



export type AdminCustomerInsight = {
  id: number;
  username: string;
  full_name: string;
  email: string;
  paid_order_count: number;
  total_spent: number;
  last_paid_order: string | null;
};
export type AdminCustomerOrder = {
  id: number;
  status: string;
  status_label: string;
  is_paid: boolean;
  created_at: string;
  pay_date: string | null;
  total: number;
  items_count: number;
};
export type AdminCustomerInsightsPage = {
  results: AdminCustomerInsight[];
  count: number;
  page: number;
  page_size: number;
  next: boolean;
  previous: boolean;
  stats: { paid_order_count: number; paid_revenue: number; customer_count: number };
  selected_user_id: number | null;
  orders: AdminCustomerOrder[];
};
export const getAdminCustomerInsights = createServerFn({ method: "GET" })
  .validator((data: { search?: string; page?: number; user_id?: number } = {}) => data)
  .handler(async ({ data }) => {
    const params = new URLSearchParams();
    if (data.search) params.set("search", data.search);
    if (data.page) params.set("page", String(data.page));
    if (data.user_id) params.set("user_id", String(data.user_id));
    return djangoFetch<AdminCustomerInsightsPage>(`/orders/manage/customer-insights/?${params.toString()}`);
  });


export interface AdminShipmentOrder {
  id: number;
  status: string;
  status_label: string;
  created_at: string;
  total: number;
  is_paid: boolean;
  customer: { id: number; name: string; phone: string };
  address: { province: string; city: string; postal_code: string; exact_address: string; phone: string } | null;
  items: { id: number; name: string; variant: string; ordered: number; cancelled: number; allocated: number; shipped: number; remaining: number; cancellation_reason: string }[];
  shipments: { id: number; status: string; status_label: string; shipping_carrier: string; tracking_number: string; items: { order_item_id: number; name: string; quantity: number }[] }[];
}
export interface AdminShipmentQueue {
  count: number; page: number; page_size: number; total_pages: number;
  next: boolean; previous: boolean; filter: string;
  counts: { all: number; pending: number; transit: number; not_delivered: number; delivered: number; cancelled: number; unpaid: number };
  results: AdminShipmentOrder[];
}
export const getAdminShipmentQueue = createServerFn({ method: "GET" })
  .validator((data: { page?: number; filter?: string } = {}) => data)
  .handler(async ({ data }) => {
    const params = new URLSearchParams();
    if (data.page) params.set("page", String(data.page));
    if (data.filter) params.set("filter", data.filter);
    return djangoFetch<AdminShipmentQueue>(`/orders/manage/shipping/?${params.toString()}`);
  });
export const createAdminShipment = createServerFn({ method: "POST" })
  .validator((data: { orderId: number; shipping_carrier: string; tracking_number: string; items: { order_item_id: number; quantity: number }[] }) => data)
  .handler(async ({ data }) => djangoFetch<{ id: number; status: string }>(
    `/orders/manage/shipping/${data.orderId}/`,
    { method: "POST", body: JSON.stringify({ shipping_carrier: data.shipping_carrier, tracking_number: data.tracking_number, items: data.items }) },
  ));
export const cancelAdminOrderItem = createServerFn({ method: "POST" })
  .validator((data: { orderItemId: number; quantity: number; reason: string }) => data)
  .handler(async ({ data }) => djangoFetch<{ id: number; cancelled_quantity: number; remaining_quantity: number }>(
    `/orders/manage/order-items/${data.orderItemId}/cancel/`,
    { method: "POST", body: JSON.stringify({ quantity: data.quantity, reason: data.reason }) },
  ));
export const updateAdminShipmentStatus = createServerFn({ method: "POST" })
  .validator((data: { shipmentId: number; status: "delivered" | "cancelled" }) => data)
  .handler(async ({ data }) => djangoFetch<{ id: number; status: string }>(
    `/orders/manage/shipments/${data.shipmentId}/`,
    { method: "PATCH", body: JSON.stringify({ status: data.status }) },
  ));
