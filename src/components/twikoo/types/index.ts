/**
 * 客户端共享类型（1.x 各组件内散落的「隐式对象」的显式化）。
 *
 * 说明：`CommentDto` 对应服务端 `parseComment` 下发的评论 DTO（
 * `COMMENT_GET` 响应项）；`ServerConfig` 对应 `GET_CONFIG` 公开配置，
 * `ServerAdminConfig` 对应 `GET_CONFIG_FOR_ADMIN` 全量配置（在公开配置基础上扩展）。
 * 值以字符串为主，开关类为 `'true'`/`'false'` 字符串——1.x 的配置约定。
 */

/** 配置项值的基础形态（未列出的未知配置键回退到此类型） */
export type ServerConfigValue = string | number | boolean | undefined;

/**
 * 公开服务端配置项（`GET_CONFIG` 下发，评论区/提交框等前台组件消费）。
 *
 * 已知字段收紧为具体类型（如 `VERSION?: string`），避免读取时还要做
 * `String(...)` / 类型断言；新增公开配置项时在此补充即可。
 */
export interface KnownServerConfig {
	/** 服务端版本号 */
	VERSION?: string;
	/** 当前访问者是否为管理员 */
	IS_ADMIN?: boolean;
	/** Cap 内嵌模式（服务端注入，仅作真值判断） */
	CAP_BUILTIN?: boolean;

	/* ---------- 通用展示 ---------- */
	/** 站长标识文案 */
	MASTER_TAG?: string;
	/** 评论框背景图 */
	COMMENT_BG_IMG?: string;
	/** 评论框占位提示（支持 `<br>`） */
	COMMENT_PLACEHOLDER?: string;
	/** 头像 CDN 域名 */
	GRAVATAR_CDN?: string;
	/** 默认头像占位 */
	DEFAULT_GRAVATAR?: string;
	/** 评论排序方式（`'true'`/`'false'` 字符串） */
	SHOW_ORDER?: string;
	/** 是否显示点踩（`'true'`/`'false'` 字符串） */
	SHOW_DISLIKE?: string;
	/** 评论框显示的字段列表（逗号分隔） */
	DISPLAYED_FIELDS?: string;
	/** 评论框必填字段列表（逗号分隔） */
	REQUIRED_FIELDS?: string;
	/** 隐藏管理入口的口令（匹配当前昵称） */
	HIDE_ADMIN_CRYPT?: string;

	/* ---------- 隐私 ---------- */
	/** 是否显示 User-Agent（`'true'`/`'false'` 字符串） */
	SHOW_UA?: string;
	/** 是否显示 IP 归属地（`'true'`/`'false'` 字符串） */
	SHOW_REGION?: string;

	/* ---------- 插件 ---------- */
	/** 图床服务名（`qcloud`/`7bu`/`see`/`lskypro`/`piclist`/`easyimage`/`chevereto`/`s3` 等） */
	IMAGE_CDN?: string;
	/** 是否显示表情（`'true'`/`'false'` 字符串） */
	SHOW_EMOTION?: string;
	/** 表情包数据地址 */
	EMOTION_CDN?: string;
	/** 是否启用代码高亮（`'true'`/`'false'` 字符串） */
	HIGHLIGHT?: string;
	/** 代码高亮主题 */
	HIGHLIGHT_THEME?: string;
	/** 代码高亮插件（逗号分隔） */
	HIGHLIGHT_PLUGIN?: string;
	/** 是否启用图片灯箱（`'true'`/`'false'` 字符串） */
	LIGHTBOX?: string;

	/* ---------- 评论限制 ---------- */
	/** 评论最大长度（≤0 不限） */
	LIMIT_LENGTH?: string;

	/* ---------- 人机验证（公开部分） ---------- */
	/** 人机验证提供方（`Turnstile`/`Geetest`/`Cap` 或空串） */
	CAPTCHA_PROVIDER?: string;
	/** Turnstile Site Key */
	TURNSTILE_SITE_KEY?: string;
	/** Geetest Captcha ID */
	GEETEST_CAPTCHA_ID?: string;
	/** Cap API 地址 */
	CAP_API_ENDPOINT?: string;
}

/**
 * 服务端公开配置（键为配置名；值为字符串/布尔/数字；未设置项缺省）。
 *
 * 以 `&` 交叉：已知字段用 {@link KnownServerConfig} 收紧类型，
 * 其余未知键（历史配置、后续版本新增项）仍走索引签名，保持向前兼容。
 */
export type ServerConfig = Record<string, ServerConfigValue> &
	KnownServerConfig;

/**
 * 管理端扩展配置项（仅 `GET_CONFIG_FOR_ADMIN` 下发、管理面板读写）。
 *
 * 包含通用后台设置、图床/S3 凭证、反垃圾、人机验证密钥、通知与邮件等敏感/后台字段。
 */
export interface KnownServerAdminConfig {
	/* ---------- 通用 ---------- */
	/** 站点名称 */
	SITE_NAME?: string;
	/** 站点地址 */
	SITE_URL?: string;
	/** 允许跨域的来源 */
	CORS_ALLOW_ORIGIN?: string;
	/** 站长昵称 */
	BLOGGER_NICK?: string;
	/** 站长邮箱 */
	BLOGGER_EMAIL?: string;
	/** 评论每页条数（服务端分页用） */
	COMMENT_PAGE_SIZE?: string;
	/** QQ 昵称接口 Key */
	QQ_API_KEY?: string;

	/* ---------- 插件 ---------- */
	/** 自建图床地址 */
	IMAGE_CDN_URL?: string;
	/** 图床 Token */
	IMAGE_CDN_TOKEN?: string;
	/** 历史字段：图床是否启用（随 `IMAGE_CDN` 同步回写） */
	SHOW_IMAGE?: string;
	/** S3 区域 */
	S3_REGION?: string;
	/** S3 存储桶 */
	S3_BUCKET?: string;
	/** S3 Access Key ID */
	S3_ACCESS_KEY_ID?: string;
	/** S3 Secret Access Key */
	S3_SECRET_ACCESS_KEY?: string;
	/** S3 端点 */
	S3_ENDPOINT?: string;
	/** S3 是否强制路径风格（`'true'`/`'false'` 字符串） */
	S3_FORCE_PATH_STYLE?: string;
	/** S3 CDN 地址 */
	S3_CDN_URL?: string;
	/** S3 路径前缀 */
	S3_PATH_PREFIX?: string;
	/** NSFW 检测接口地址 */
	NSFW_API_URL?: string;
	/** NSFW 检测阈值 */
	NSFW_THRESHOLD?: string;

	/* ---------- 反垃圾 ---------- */
	/** Akismet Key */
	AKISMET_KEY?: string;
	/** 腾讯云 SecretId */
	QCLOUD_SECRET_ID?: string;
	/** 腾讯云 SecretKey */
	QCLOUD_SECRET_KEY?: string;
	/** 腾讯云内容安全 BizType */
	QCLOUD_CMS_BIZTYPE?: string;
	/** 单 IP 每分钟评论上限 */
	LIMIT_PER_MINUTE?: string;
	/** 全站每分钟评论上限 */
	LIMIT_PER_MINUTE_ALL?: string;
	/** 屏蔽词（逗号/换行分隔） */
	FORBIDDEN_WORDS?: string;
	/** 拦截词（命中直接拒绝） */
	BLOCKED_WORDS?: string;
	/** 垃圾评论是否通知 */
	NOTIFY_SPAM?: string;
	/** 是否隐藏垃圾评论 */
	HIDE_SPAM?: string;
	/** JEV API Key */
	JEV_API_KEY?: string;
	/** JEV API 地址 */
	JEV_API_ENDPOINT?: string;
	/** JEV 模型 */
	JEV_MODEL?: string;
	/** JEV 垃圾判定阈值 */
	JEV_SPAM_THRESHOLD?: string;
	/** LLM API Key */
	LLM_API_KEY?: string;
	/** LLM API 地址 */
	LLM_API_ENDPOINT?: string;
	/** LLM 模型 */
	LLM_MODEL?: string;
	/** LLM 请求附加 JSON */
	LLM_REQUEST_EXTRA_JSON?: string;
	/** LLM 垃圾判定提示词 */
	LLM_SPAM_PROMPT?: string;
	/** LLM 超时时间 */
	LLM_TIMEOUT?: string;
	/** LLM 最大重试次数 */
	LLM_MAX_RETRIES?: string;

	/* ---------- 人机验证（密钥） ---------- */
	/** Turnstile Secret Key */
	TURNSTILE_SECRET_KEY?: string;
	/** Geetest Captcha Key */
	GEETEST_CAPTCHA_KEY?: string;
	/** Cap Secret Key */
	CAP_SECRET_KEY?: string;

	/* ---------- 即时消息 ---------- */
	/** Pushoo 渠道 */
	PUSHOO_CHANNEL?: string;
	/** Pushoo Token */
	PUSHOO_TOKEN?: string;
	/** ServerChan 邮件通知开关 */
	SC_MAIL_NOTIFY?: string;

	/* ---------- 邮件 ---------- */
	/** 发件人邮箱 */
	SENDER_EMAIL?: string;
	/** 发件人名称 */
	SENDER_NAME?: string;
	/** SMTP 服务商 */
	SMTP_SERVICE?: string;
	/** SMTP 主机 */
	SMTP_HOST?: string;
	/** SMTP 端口 */
	SMTP_PORT?: string;
	/** SMTP 是否使用 SSL/TLS（`'true'`/`'false'` 字符串） */
	SMTP_SECURE?: string;
	/** SMTP 用户名 */
	SMTP_USER?: string;
	/** SMTP 密码 */
	SMTP_PASS?: string;
	/** 评论通知邮件主题 */
	MAIL_SUBJECT?: string;
	/** 评论通知邮件模板 */
	MAIL_TEMPLATE?: string;
	/** 管理员通知邮件主题 */
	MAIL_SUBJECT_ADMIN?: string;
	/** 管理员通知邮件模板 */
	MAIL_TEMPLATE_ADMIN?: string;
}

/**
 * 管理端全量配置（`GET_CONFIG_FOR_ADMIN` 下发）。
 *
 * 在公开配置 {@link ServerConfig} 基础上以 `&` 扩展后台/敏感字段，
 * 因此管理面板既能读取公开字段（`VERSION`/`LIGHTBOX`/`HIGHLIGHT` 等），
 * 也能读写仅后台可见的配置项。
 */
export type ServerAdminConfig = ServerConfig & KnownServerAdminConfig;

/** 评论提交框的 meta 数据（昵称 / 邮箱 / 网址） */
export interface MetaData {
	nick: string;
	mail: string;
	link: string;
}

/** 评论 DTO（服务端 `parseComment` 产出，含渲染所需的派生字段） */
export interface CommentDto {
	/** 评论 ID */
	id: string;
	/** 所属页面路径 */
	url?: string;
	/** 昵称 */
	nick?: string;
	/** 邮箱（管理员可见） */
	mail?: string;
	/** 邮箱 hash（头像回退） */
	mailMd5?: string;
	/** 个人站点 */
	link?: string;
	/** 头像地址 */
	avatar?: string;
	/** 已渲染为 HTML 的评论正文 */
	comment?: string;
	/** 评论 Markdown 原文（管理端编辑用；历史数据可能缺失） */
	markdown?: string;
	/** User-Agent */
	ua?: string;
	/** IP 归属地（`SHOW_REGION` 开启时下发） */
	ipRegion?: string;
	/** 操作系统（`SHOW_UA` 开启时下发） */
	os?: string;
	/** 浏览器（`SHOW_UA` 开启时下发） */
	browser?: string;
	/** 创建时间戳 */
	created?: number;
	/** 更新时间戳 */
	updated?: number;
	/** 父评论 ID */
	pid?: string;
	/** 根评论 ID */
	rid?: string;
	/** 被回复者昵称 */
	ruser?: string;
	/** 点赞数 */
	ups?: number;
	/** 点踩数 */
	downs?: number;
	/** 当前访问者是否已点赞 */
	liked?: boolean;
	/** 当前访问者是否已点踩 */
	disliked?: boolean;
	/** 是否被标记为垃圾评论 */
	isSpam?: boolean;
	/** 是否置顶 */
	top?: boolean;
	/** 是否站长 */
	master?: boolean;
	/** 是否当前访问者本人发表 */
	isOwner?: boolean;
	/** 是否为 account 登录身份发表的评论 */
	verified?: boolean;
	/** 相对时间（`GET_RECENT_COMMENTS` 追加字段） */
	relativeTime?: string;
	/** 构建期预定义评论标记：只读、不可编辑/删除/互动 */
	preset?: boolean;
	/** 预定义评论正文已是最终 HTML：客户端跳过消毒与后处理 */
	rawHtml?: boolean;
	/** 预定义评论徽标（字面量或 Twikoo 词表键） */
	badges?: string[];
	/** 预定义评论限定语言；缺省表示所有语言可见 */
	lang?: string;
	/** 预定义评论展示用日期文本（原样取 frontmatter date，避免时区偏移） */
	dateText?: string;
	/** 预定义评论相对用户评论的位置 */
	sortMode?: "before" | "after";
	/** 预定义评论排序权重（越大越靠前） */
	sortWeight?: number;
	/** 子回复（主楼才有；`COMMENT_GET` 已归组） */
	replies: CommentDto[];
}
