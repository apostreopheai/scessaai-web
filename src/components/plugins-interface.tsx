"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { backendRequest } from "@/lib/backend-api";

type LegacyPluginCategory =
  | "Productivity" | "Creativity" | "Developer Tools" | "Business & Operations"
  | "Data & Analytics" | "Communication" | "Education & Research" | "Security"
  | "Finance" | "Healthcare" | "Travel" | "Entertainment" | "Other";

type DirectoryCategory =
  | "AI & Machine Learning"
  | "Business & Operations"
  | "Communication & Collaboration"
  | "Customer Support"
  | "Data & Analytics"
  | "Design & Creativity"
  | "Developer Tools"
  | "DevOps & Cloud"
  | "Education & Learning"
  | "Finance & Accounting"
  | "Food & Delivery"
  | "Government & Public Services"
  | "Health & Fitness"
  | "HR & Recruiting"
  | "Legal & Compliance"
  | "Lifestyle"
  | "Marketing"
  | "Media & Entertainment"
  | "Productivity & Project Management"
  | "Real Estate & Property"
  | "Research & Science"
  | "Sales & CRM"
  | "Security & Privacy"
  | "Shopping & Commerce"
  | "Travel & Mobility"
  | "Writing & Translation"
  | "Other";

type IntegrationType = "app" | "mcp" | "custom";
type Transport = "streamable-http" | "sse";

function normalizeSearchText(value: string): string {
  const normalized = value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

  // Common spelling correction: accept "calender" when searching for Calendar apps.
  const searchAliases: Record<string, string> = {
    calender: "calendar",
  };

  return normalized
    .split(/\s+/)
    .map((term) => searchAliases[term] || term)
    .join(" ");
}


interface PluginAppEntry {
  id: string;
  name: string;
  description?: string;
  logoUrl?: string;
  websiteUrl?: string;
}

interface PluginItem {
  id: string;
  name: string;
  description: string;
  category: LegacyPluginCategory | DirectoryCategory;
  logoUrl?: string;
  logoSource?: string;
  logoSlug?: string;
  domain?: string;
  homepageUrl?: string;
  source?: string;
  sourceUrl?: string;
  publisherName?: string;
  about?: string;
  uses?: string[];
  howToUse?: string[];
  examplePrompts?: string[];
  capabilities?: string[];
  apps?: PluginAppEntry[];
  screenshots?: string[];
  version?: string;
  categories?: string[];
  privacyPolicyUrl?: string;
  termsOfServiceUrl?: string;
  documentationUrl?: string;
  supportUrl?: string;
  integrationStatus?: string;
  permissions?: string[];
  integrationType?: IntegrationType;
  endpointUrl?: string;
  transport?: Transport;
  /** Platform-wide installation total supplied by the catalogue API. */
  globalInstallCount?: number;
}

function matchesPluginSearch(plugin: PluginItem, query: string): boolean {
  const normalizedQuery = normalizeSearchText(query);
  if (!normalizedQuery) return true;

  const searchableValues = [
    plugin.id,
    plugin.name,
    plugin.description,
    plugin.category,
    plugin.publisherName,
    plugin.domain,
    plugin.homepageUrl,
    plugin.source,
    plugin.sourceUrl,
    plugin.integrationStatus,
    plugin.integrationType,
    plugin.endpointUrl,
    plugin.transport,
    plugin.logoSource,
    plugin.about,
    plugin.version,
    ...(plugin.categories ?? []),
    ...(plugin.permissions ?? []),
    ...(plugin.uses ?? []),
    ...(plugin.howToUse ?? []),
    ...(plugin.examplePrompts ?? []),
    ...(plugin.capabilities ?? []),
    ...(plugin.apps ?? []).flatMap((app) => [app.name, app.description, app.websiteUrl]),
  ];

  const searchableText = normalizeSearchText(
    searchableValues.filter((value): value is string => typeof value === "string").join(" "),
  );

  // Every search term must match at least one part of the plugin metadata.
  // normalizeSearchText also handles common aliases such as "calender" → "calendar".
  return normalizedQuery
    .split(/\s+/)
    .filter(Boolean)
    .every((term) => searchableText.includes(term));
}

interface CatalogResponse {
  success?: boolean;
  plugins?: unknown[];
  nextCursor?: string | null;
  error?: string;
}
interface InstalledPluginRecord {
  id: string;
  pluginId?: string;
  installed?: boolean;
  connected?: boolean;
}
interface InstalledPluginsResponse {
  success?: boolean;
  plugins?: InstalledPluginRecord[];
}
interface InstalledPluginUpdateResponse {
  success?: boolean;
  installed?: boolean;
  connected?: boolean;
  pluginId?: string;
}
interface PluginsInterfaceProps {
  onBack?: () => void;
  onPluginAction?: (pluginId: string, action: "add" | "remove") => void;
}
interface CustomMcpServer {
  id: string;
  name: string;
  endpointUrl: string;
  transport: Transport;
  createdAt: number;
}

const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:4000";
const RECENTS_KEY = "thinkclerk-recent-plugins";
const CUSTOM_PLUGINS_KEY = "thinkclerk-custom-plugins";
const MCP_SERVERS_KEY = "thinkclerk-mcp-servers";
const DIRECTORY_PAGE_SIZE = 100;

// Editorially curated recommendations. These are ThinkClerk Featured picks,
// not a claimed popularity ranking.
const FEATURED_PLUGIN_IDS = [
  "gmail",
  "google-drive",
  "google-calendar",
  "notion",
  "canva",
  "figma",
  "github",
  "slack",
  "linear",
  "microsoft-teams",
  "dropbox",
  "asana",
  "vercel",
  "supabase",
  "shopify",
  "zendesk",
  "intercom",
  "deepl",
  "grammarly",
] as const;

const FEATURED_INITIAL_COUNT = 8;
const FEATURED_PAGE_SIZE = 4;

const categories: DirectoryCategory[] = [
  "AI & Machine Learning",
  "Business & Operations",
  "Communication & Collaboration",
  "Customer Support",
  "Data & Analytics",
  "Design & Creativity",
  "Developer Tools",
  "DevOps & Cloud",
  "Education & Learning",
  "Finance & Accounting",
  "Food & Delivery",
  "Government & Public Services",
  "Health & Fitness",
  "HR & Recruiting",
  "Legal & Compliance",
  "Lifestyle",
  "Marketing",
  "Media & Entertainment",
  "Productivity & Project Management",
  "Real Estate & Property",
  "Research & Science",
  "Sales & CRM",
  "Security & Privacy",
  "Shopping & Commerce",
  "Travel & Mobility",
  "Writing & Translation",
  "Other",
];

// The current catalogue API still stores the original 13 category labels.
// This adapter keeps the approved 27-category UI compatible with the existing API.
const legacyCategories: LegacyPluginCategory[] = [
  "Productivity", "Creativity", "Developer Tools", "Business & Operations",
  "Data & Analytics", "Communication", "Education & Research", "Security",
  "Finance", "Healthcare", "Travel", "Entertainment", "Other",
];

const categoryDescriptions: Record<DirectoryCategory, string> = {
  "AI & Machine Learning": "Discover AI models, intelligent agents and machine-learning tools.",
  "Business & Operations": "Explore tools for running day-to-day business workflows and operations.",
  "Communication & Collaboration": "Bring conversations, meetings and team collaboration together.",
  "Customer Support": "Find customer service, help-desk and support workflow integrations.",
  "Data & Analytics": "Work with databases, dashboards, reporting and business intelligence.",
  "Design & Creativity": "Create visual content, prototypes, presentations and creative work.",
  "Developer Tools": "Explore coding, APIs, databases and software-development tools.",
  "DevOps & Cloud": "Manage cloud infrastructure, deployments and development operations.",
  "Education & Learning": "Discover learning platforms, educational resources and study tools.",
  "Finance & Accounting": "Manage financial information, accounting and payment workflows.",
  "Food & Delivery": "Explore food services, restaurants and delivery integrations.",
  "Government & Public Services": "Find public-sector information and government service tools.",
  "Health & Fitness": "Explore health, wellness, fitness and personal activity tools.",
  "HR & Recruiting": "Support hiring, recruiting, employee and workforce workflows.",
  "Legal & Compliance": "Work with legal information, governance and compliance tools.",
  "Lifestyle": "Discover tools for everyday activities and personal interests.",
  "Marketing": "Plan campaigns, manage audiences and understand marketing performance.",
  "Media & Entertainment": "Explore music, video, podcasts, games and entertainment services.",
  "Productivity & Project Management": "Organise tasks, documents, schedules and projects.",
  "Real Estate & Property": "Explore property listings, real-estate data and housing services.",
  "Research & Science": "Discover scientific literature, research data and specialist tools.",
  "Sales & CRM": "Manage leads, customer relationships and sales workflows.",
  "Security & Privacy": "Explore security, privacy, risk and protection tools.",
  "Shopping & Commerce": "Discover online stores, product catalogues and commerce services.",
  "Travel & Mobility": "Explore flights, accommodation, routes and mobility services.",
  "Writing & Translation": "Find writing, editing, language and translation tools.",
  "Other": "Explore integrations that do not fit another directory category.",
};

const categoryApiCompatibility: Record<DirectoryCategory, LegacyPluginCategory> = {
  "AI & Machine Learning": "Other",
  "Business & Operations": "Business & Operations",
  "Communication & Collaboration": "Communication",
  "Customer Support": "Communication",
  "Data & Analytics": "Data & Analytics",
  "Design & Creativity": "Creativity",
  "Developer Tools": "Developer Tools",
  "DevOps & Cloud": "Developer Tools",
  "Education & Learning": "Education & Research",
  "Finance & Accounting": "Finance",
  "Food & Delivery": "Other",
  "Government & Public Services": "Other",
  "Health & Fitness": "Healthcare",
  "HR & Recruiting": "Other",
  "Legal & Compliance": "Security",
  "Lifestyle": "Other",
  "Marketing": "Business & Operations",
  "Media & Entertainment": "Entertainment",
  "Productivity & Project Management": "Productivity",
  "Real Estate & Property": "Other",
  "Research & Science": "Education & Research",
  "Sales & CRM": "Business & Operations",
  "Security & Privacy": "Security",
  "Shopping & Commerce": "Other",
  "Travel & Mobility": "Travel",
  "Writing & Translation": "Creativity",
  "Other": "Other",
};

// Local starter entries keep the marketplace useful before the live directory finishes loading.
const starterPlugins: PluginItem[] = [
  // Productivity
  { id: "gmail", name: "Gmail", description: "Read and manage Gmail.", category: "Productivity", logoSlug: "gmail", domain: "gmail.com" },
  { id: "google-drive", name: "Google Drive", description: "Work across Drive, Docs, Sheets and Slides.", category: "Productivity", logoSlug: "googledrive", domain: "drive.google.com" },
  { id: "google-calendar", name: "Google Calendar", description: "Manage Google Calendar events and schedules.", category: "Productivity", logoSlug: "googlecalendar", domain: "calendar.google.com" },
  { id: "notion", name: "Notion", description: "Notion docs and workflows for knowledge and projects.", category: "Productivity", logoSlug: "notion", domain: "notion.so" },
  { id: "granola", name: "Granola", description: "Add meeting context and searchable meeting notes.", category: "Productivity", logoSlug: "granola", domain: "granola.ai" },
  { id: "fireflies", name: "Fireflies", description: "Search meeting transcripts and conversation notes.", category: "Productivity", logoSlug: "fireflies", domain: "fireflies.ai" },
  { id: "outlook-calendar", name: "Outlook Calendar", description: "Manage Outlook schedules and calendar events.", category: "Productivity", logoSlug: "microsoftoutlook", domain: "outlook.office.com" },
  { id: "plaud", name: "Plaud", description: "Retrieve insights from your Plaud recordings.", category: "Productivity", logoSlug: "plaud", domain: "plaud.ai" },
  { id: "otter-ai", name: "Otter.ai", description: "Search meeting notes and transcripts.", category: "Productivity", logoSlug: "otter", domain: "otter.ai" },
  { id: "atlassian-rovo", name: "Atlassian Rovo", description: "Work with Jira, Confluence and Atlassian knowledge.", category: "Productivity", logoSlug: "atlassian", domain: "atlassian.com" },
  { id: "linear", name: "Linear", description: "Manage product issues and engineering projects.", category: "Productivity", logoSlug: "linear", domain: "linear.app" },
  { id: "monday", name: "monday.com", description: "Manage projects, boards and team workflows.", category: "Productivity", logoSlug: "mondaydotcom", domain: "monday.com" },
  { id: "outlook-email", name: "Outlook Email", description: "Find and triage Outlook inbox messages.", category: "Productivity", logoSlug: "microsoftoutlook", domain: "outlook.office.com" },
  { id: "microsoft-teams", name: "Microsoft Teams", description: "Look up chats, meetings and team messages.", category: "Productivity", logoSlug: "microsoftteams", domain: "teams.microsoft.com" },
  { id: "sharepoint", name: "SharePoint", description: "Search shared sites, files and documents.", category: "Productivity", logoSlug: "microsoftsharepoint", domain: "sharepoint.com" },
  { id: "dropbox", name: "Dropbox", description: "Find, create and work with stored files.", category: "Productivity", logoSlug: "dropbox", domain: "dropbox.com" },
  { id: "evernote", name: "Evernote", description: "Search and organise notes and saved information.", category: "Productivity", logoSlug: "evernote", domain: "evernote.com" },
  { id: "todoist", name: "Todoist", description: "Organise tasks, projects and due dates.", category: "Productivity", logoSlug: "todoist", domain: "todoist.com" },
  { id: "trello", name: "Trello", description: "Manage boards, cards and team tasks.", category: "Productivity", logoSlug: "trello", domain: "trello.com" },
  { id: "asana", name: "Asana", description: "Coordinate projects, tasks and team work.", category: "Productivity", logoSlug: "asana", domain: "asana.com" },
  { id: "clickup", name: "ClickUp", description: "Bring tasks, docs and project status together.", category: "Productivity", logoSlug: "clickup", domain: "clickup.com" },
  { id: "remote-desktop-commander", name: "Remote Desktop Commander", description: "Build and automate desktop workflows.", category: "Productivity", logoSlug: "windows", domain: "remotedesktopcommander.com" },
  // Creativity
  { id: "canva", name: "Canva", description: "Create, review and edit designs.", category: "Creativity", logoSlug: "canva", domain: "canva.com" },
  { id: "higgsfield", name: "Higgsfield", description: "Create images and videos with creative AI tools.", category: "Creativity", logoSlug: "higgsfield", domain: "higgsfield.ai" },
  { id: "product-design", name: "Product Design", description: "Explore product ideas and prototype concepts.", category: "Creativity", logoSlug: "figma", domain: "figma.com" },
  { id: "figma", name: "Figma", description: "Bring design files into design-to-code workflows.", category: "Creativity", logoSlug: "figma", domain: "figma.com" },
  { id: "magnific", name: "Magnific", description: "Create and enhance images and visual designs.", category: "Creativity", logoSlug: "magnific", domain: "magnific.ai" },
  { id: "heygen", name: "HeyGen", description: "Create AI-assisted videos and presentations.", category: "Creativity", logoSlug: "heygen", domain: "heygen.com" },
  { id: "mobbin", name: "Mobbin", description: "Explore real-world app and website design references.", category: "Creativity", logoSlug: "mobbin", domain: "mobbin.com" },
  { id: "runway", name: "Runway", description: "Create and edit videos with AI tools.", category: "Creativity", logoSlug: "runway", domain: "runwayml.com" },
  { id: "invideo", name: "invideo", description: "Create videos from ideas and scripts.", category: "Creativity", logoSlug: "invideo", domain: "invideo.io" },
  { id: "tldraw", name: "tldraw", description: "Draw diagrams and visualise ideas.", category: "Creativity", logoSlug: "tldraw", domain: "tldraw.com" },
  { id: "magicpath", name: "MagicPath", description: "Design interfaces and product concepts.", category: "Creativity", logoSlug: "magic", domain: "magicpath.ai" },
  { id: "superpowers", name: "Superpowers", description: "Add reusable development and creative workflows.", category: "Creativity", logoSlug: "superpowers", domain: "github.com" },
  { id: "adobe", name: "Adobe", description: "Design, combine and edit creative content.", category: "Creativity", logoSlug: "adobe", domain: "adobe.com" },
  { id: "webflow", name: "Webflow", description: "Manage and update Webflow sites.", category: "Creativity", logoSlug: "webflow", domain: "webflow.com" },
  // Developer tools
  { id: "github", name: "GitHub", description: "Triage pull requests, issues, CI and code workflows.", category: "Developer Tools", logoSlug: "github", domain: "github.com" },
  { id: "datadog", name: "Datadog (Preview)", description: "Search and act on observability data.", category: "Developer Tools", logoSlug: "datadog", domain: "datadoghq.com" },
  { id: "supabase", name: "Supabase", description: "Manage and query databases.", category: "Developer Tools", logoSlug: "supabase", domain: "supabase.com" },
  { id: "vercel", name: "Vercel", description: "Build and deploy web apps and agents.", category: "Developer Tools", logoSlug: "vercel", domain: "vercel.com" },
  { id: "exa", name: "Exa", description: "Web search for AI agents.", category: "Developer Tools", logoSlug: "exa", domain: "exa.ai" },
  { id: "neon-postgres", name: "Neon Postgres", description: "Manage serverless Postgres databases.", category: "Developer Tools", logoSlug: "neon", domain: "neon.tech" },
  { id: "devpost", name: "Devpost Hackathons", description: "Find hackathons and review project submissions.", category: "Developer Tools", logoSlug: "devpost", domain: "devpost.com" },
  { id: "context7", name: "Context7", description: "Find up-to-date software documentation.", category: "Developer Tools", logoSlug: "context7", domain: "context7.com" },
  { id: "base44", name: "Base44", description: "Build apps and workflows with AI tools.", category: "Developer Tools", logoSlug: "base44", domain: "base44.com" },
  { id: "gitlab", name: "GitLab", description: "Review code projects and merge requests.", category: "Developer Tools", logoSlug: "gitlab", domain: "gitlab.com" },
  { id: "bitbucket", name: "Bitbucket", description: "Work with repositories and code reviews.", category: "Developer Tools", logoSlug: "bitbucket", domain: "bitbucket.org" },
  { id: "jira", name: "Jira", description: "Track issues, sprints and project progress.", category: "Developer Tools", logoSlug: "jira", domain: "atlassian.com" },
  { id: "postman", name: "Postman", description: "Work with API collections and requests.", category: "Developer Tools", logoSlug: "postman", domain: "postman.com" },
  { id: "firecrawl", name: "Firecrawl", description: "Search and access website data for projects.", category: "Developer Tools", logoSlug: "firecrawl", domain: "firecrawl.dev" },
  { id: "render", name: "Render", description: "Review and manage cloud application resources.", category: "Developer Tools", logoSlug: "render", domain: "render.com" },
  { id: "parallel-search", name: "Parallel Search", description: "Search the web for AI workflows.", category: "Developer Tools", logoSlug: "parallel", domain: "parallel.ai" },
  { id: "posthog", name: "PostHog", description: "Analyse product data and app usage.", category: "Developer Tools", logoSlug: "posthog", domain: "posthog.com" },
  // Business & operations
  { id: "shopify", name: "Shopify", description: "Build and manage online stores.", category: "Business & Operations", logoSlug: "shopify", domain: "shopify.com" },
  { id: "zoho-crm", name: "Zoho CRM", description: "Automate sales operations and customer workflows.", category: "Business & Operations", logoSlug: "zoho", domain: "zoho.com" },
  { id: "hubspot", name: "HubSpot", description: "Turn customer insights into business actions.", category: "Business & Operations", logoSlug: "hubspot", domain: "hubspot.com" },
  { id: "apollo", name: "Apollo.io", description: "Find business contacts and company information.", category: "Business & Operations", logoSlug: "apollo", domain: "apollo.io" },
  { id: "zoominfo", name: "ZoomInfo", description: "Explore business information and company data.", category: "Business & Operations", logoSlug: "zoominfo", domain: "zoominfo.com" },
  { id: "attio", name: "Attio", description: "Work with customer and relationship records.", category: "Business & Operations", logoSlug: "attio", domain: "attio.com" },
  { id: "metricool", name: "Metricool", description: "Analyse and schedule social posts.", category: "Business & Operations", logoSlug: "metricool", domain: "metricool.com" },
  { id: "klaviyo", name: "Klaviyo", description: "Understand marketing performance and customer activity.", category: "Business & Operations", logoSlug: "klaviyo", domain: "klaviyo.com" },
  { id: "stripe", name: "Stripe", description: "Review payment and business information.", category: "Business & Operations", logoSlug: "stripe", domain: "stripe.com" },
  { id: "wix", name: "Wix", description: "Manage website and online business content.", category: "Business & Operations", logoSlug: "wix", domain: "wix.com" },
  { id: "wpvibe", name: "WPVibe", description: "Work with WordPress site tools.", category: "Business & Operations", logoSlug: "wordpress", domain: "wpvibe.com" },
  // Data & analytics
  { id: "data-analytics", name: "Data Analytics", description: "Answer product and business questions with data.", category: "Data & Analytics", logoSlug: "openai", domain: "openai.com" },
  { id: "mixpanel", name: "Mixpanel", description: "Query and analyse product analytics.", category: "Data & Analytics", logoSlug: "mixpanel", domain: "mixpanel.com" },
  { id: "bigquery", name: "BigQuery", description: "Query and manage BigQuery data.", category: "Data & Analytics", logoSlug: "googlebigquery", domain: "cloud.google.com" },
  { id: "motherduck", name: "MotherDuck", description: "Get answers from your data.", category: "Data & Analytics", logoSlug: "motherduck", domain: "motherduck.com" },
  { id: "coupler", name: "Coupler.io", description: "Analyse data from connected business apps.", category: "Data & Analytics", logoSlug: "coupler", domain: "coupler.io" },
  { id: "hex", name: "Hex", description: "Explore data and collaborate on analytics.", category: "Data & Analytics", logoSlug: "hex", domain: "hex.tech" },
  { id: "mixpanel-headless", name: "Mixpanel Headless", description: "Use Mixpanel analytics in automated workflows.", category: "Data & Analytics", logoSlug: "mixpanel", domain: "mixpanel.com" },
  { id: "snowflake", name: "Snowflake", description: "Ask governed analytics questions about data.", category: "Data & Analytics", logoSlug: "snowflake", domain: "snowflake.com" },
  { id: "databricks-genie", name: "Databricks Genie", description: "Analyse lakehouse data and dashboards.", category: "Data & Analytics", logoSlug: "databricks", domain: "databricks.com" },
  { id: "clickhouse", name: "ClickHouse", description: "Explore ClickHouse Cloud data.", category: "Data & Analytics", logoSlug: "clickhouse", domain: "clickhouse.com" },
  // Communication
  { id: "superhuman-mail", name: "Superhuman Mail", description: "Work with email and calendar context.", category: "Communication", logoSlug: "superhuman", domain: "superhuman.com" },
  { id: "zoom", name: "Zoom", description: "Review meeting information and smart meeting insights.", category: "Communication", logoSlug: "zoom", domain: "zoom.us" },
  { id: "hostinger-mail", name: "Hostinger Mail", description: "Use your Hostinger Mail account.", category: "Communication", logoSlug: "hostinger", domain: "hostinger.com" },
  { id: "mailopoly", name: "Mailopoly Inbox", description: "Search and organise emails and messages.", category: "Communication", logoSlug: "mailopoly", domain: "mailopoly.com" },
  { id: "linkedin-headline", name: "LinkedIn Headline Rewriter", description: "Improve professional profile headline drafts.", category: "Communication", logoSlug: "linkedin", domain: "linkedin.com" },
  { id: "rhythm-ai", name: "Rhythm AI Personality Tuner", description: "Customise writing tone and communication style.", category: "Communication", logoSlug: "rhythm", domain: "rhythm.ai" },
  { id: "slack", name: "Slack", description: "Read and manage Slack conversations.", category: "Communication", logoSlug: "slack", domain: "slack.com" },
  // Education & research
  { id: "readwise", name: "Readwise", description: "Save, read, search and learn from highlights.", category: "Education & Research", logoSlug: "readwise", domain: "readwise.io" },
  { id: "acumen", name: "Acumen by Talarion", description: "Keep research context and information up to date.", category: "Education & Research", logoSlug: "acumen", domain: "talarion.com" },
  { id: "consensus", name: "Consensus", description: "Explore scientific research and papers.", category: "Education & Research", logoSlug: "consensus", domain: "consensus.app" },
  { id: "sider-scholar", name: "Sider Scholar", description: "Search scholarly papers and research.", category: "Education & Research", logoSlug: "sider", domain: "sider.ai" },
  { id: "elicit", name: "Elicit", description: "Search scientific literature and evidence.", category: "Education & Research", logoSlug: "elicit", domain: "elicit.com" },
  { id: "scispace", name: "SciSpace", description: "Explore science papers and academic sources.", category: "Education & Research", logoSlug: "scispace", domain: "typeset.io" },
  { id: "academic-writing-toolkit", name: "Academic Writing Toolkit", description: "Support academic writing and research organisation.", category: "Education & Research", logoSlug: "academia", domain: "openai.com" },
  { id: "scite", name: "Scite", description: "Explore scientific citations and research context.", category: "Education & Research", logoSlug: "scite", domain: "scite.ai" },
  { id: "undermind", name: "Undermind", description: "Find and read research papers.", category: "Education & Research", logoSlug: "undermind", domain: "undermind.ai" },
  { id: "nvidia-bionemo", name: "NVIDIA BioNeMo Agent Toolkit", description: "Explore tools and workflows for BioNeMo research.", category: "Education & Research", logoSlug: "nvidia", domain: "nvidia.com" },
  { id: "tamarind-bio", name: "Tamarind Bio", description: "Explore protein and molecular design tools.", category: "Education & Research", logoSlug: "tamarindbio", domain: "tamarind.bio" },
  { id: "boltz", name: "Boltz", description: "Explore molecular and protein structure research tools.", category: "Education & Research", logoSlug: "boltz", domain: "boltz.bio" },
  { id: "inductive-bio", name: "Inductive Bio", description: "Explore computational biology models.", category: "Education & Research", logoSlug: "inductivebio", domain: "inductive.bio" },
  { id: "biohub-esm", name: "Biohub ESM", description: "Understand proteins with ESM research tools.", category: "Education & Research", logoSlug: "chan-zuckerberg-initiative", domain: "biohub.org" },
  // Security
  { id: "codex-security", name: "Codex Security", description: "Scan a codebase for security risks.", category: "Security", logoSlug: "openai", domain: "openai.com" },
  { id: "malwarebytes", name: "Malwarebytes", description: "Check links, domains and devices for security concerns.", category: "Security", logoSlug: "malwarebytes", domain: "malwarebytes.com" },
  { id: "bitdefender", name: "Bitdefender", description: "Review URLs and online safety signals.", category: "Security", logoSlug: "bitdefender", domain: "bitdefender.com" },
  { id: "vanta", name: "Vanta", description: "Work with security compliance and trust information.", category: "Security", logoSlug: "vanta", domain: "vanta.com" },
  { id: "skill-risk-check", name: "Skill Risk Check", description: "Review plugin and skill risk information before installation.", category: "Security", logoSlug: "shieldcheck", domain: "openai.com" },
  { id: "ansvar-gateway", name: "Ansvar Gateway", description: "Explore legal, security and compliance information.", category: "Security", logoSlug: "ansvar", domain: "ansvar.com" },
  { id: "ajaxx-data-scrubber", name: "AJAXX Data Scrubber", description: "Review and scrub sensitive data in workflows.", category: "Security", logoSlug: "ajaxx", domain: "ajaxx.com" },
  { id: "minimus", name: "Minimus", description: "Explore software supply-chain security information.", category: "Security", logoSlug: "minimus", domain: "minimus.io" },
  // Travel
  { id: "skyscanner", name: "Skyscanner", description: "Search flight options and travel routes.", category: "Travel", logoSlug: "skyscanner", domain: "skyscanner.com" },
  { id: "trip-com", name: "Trip.com", description: "Explore travel and accommodation options.", category: "Travel", logoSlug: "tripdotcom", domain: "trip.com" },
  { id: "flight-network", name: "Flight Network", description: "Search flight options and routes.", category: "Travel", logoSlug: "flightnetwork", domain: "flightnetwork.com" },
  { id: "edreams", name: "eDreams", description: "Explore flight and hotel options.", category: "Travel", logoSlug: "edreams", domain: "edreams.com" },
  { id: "wikiloc", name: "Wikiloc", description: "Discover outdoor trails and routes.", category: "Travel", logoSlug: "wikiloc", domain: "wikiloc.com" },
  { id: "komoot", name: "komoot", description: "Discover outdoor routes and places.", category: "Travel", logoSlug: "komoot", domain: "komoot.com" },
  { id: "foreflight", name: "ForeFlight Mobile", description: "Explore aviation planning information.", category: "Travel", logoSlug: "foreflight", domain: "foreflight.com" },
  { id: "trivago", name: "trivago", description: "Compare hotel and accommodation options.", category: "Travel", logoSlug: "trivago", domain: "trivago.com" },
  // Entertainment
  { id: "podcast-app", name: "Podcast App", description: "Discover podcasts and podcast information.", category: "Entertainment", logoSlug: "applepodcasts", domain: "podcasts.apple.com" },
  { id: "chessy", name: "Chessy", description: "Play and learn chess with an interactive assistant.", category: "Entertainment", logoSlug: "lichess", domain: "chessy.gg" },
  { id: "shazam", name: "Shazam", description: "Identify songs and explore music information.", category: "Entertainment", logoSlug: "shazam", domain: "shazam.com" },
  { id: "flixor", name: "Flixor", description: "Explore movie and television recommendations.", category: "Entertainment", logoSlug: "imdb", domain: "flixor.ai" },
  { id: "smart-chess", name: "Smart Chess", description: "Explore chess learning and strategy tools.", category: "Entertainment", logoSlug: "chessdotcom", domain: "chess.com" },
  { id: "spotify", name: "Spotify", description: "Discover music and podcasts.", category: "Entertainment", logoSlug: "spotify", domain: "spotify.com" },
  { id: "background-music", name: "Background Music", description: "Explore background music for activities.", category: "Entertainment", logoSlug: "musicbrainz", domain: "openai.com" },
  { id: "caveman-mode", name: "Caveman Mode", description: "Try a playful simplified response style.", category: "Entertainment", logoSlug: "simpleicons", domain: "openai.com" },
  // Other
  { id: "indeed", name: "Indeed", description: "Search for jobs and career information.", category: "Other", logoSlug: "indeed", domain: "indeed.com" },
  { id: "linkedin", name: "LinkedIn", description: "Explore professional profiles and information.", category: "Other", logoSlug: "linkedin", domain: "linkedin.com" },
  { id: "idealista", name: "idealista", description: "Explore property listings and real-estate information.", category: "Other", logoSlug: "idealista", domain: "idealista.com" },
  { id: "shopee", name: "Shopee", description: "Explore products and shop listings.", category: "Other", logoSlug: "shopee", domain: "shopee.com" },
  { id: "etsy", name: "Etsy", description: "Explore handmade and creative goods.", category: "Other", logoSlug: "etsy", domain: "etsy.com" },
  { id: "steer-astro", name: "Steer Astro", description: "Explore astrology-themed content.", category: "Other", logoSlug: "astro", domain: "openai.com" },
  // Customer support — directory listings only; provider authentication is not active yet.
  { id: "zendesk", name: "Zendesk", description: "Manage customer support tickets, help-center content and service workflows.", category: "Customer Support", domain: "zendesk.com", homepageUrl: "https://www.zendesk.com/", sourceUrl: "https://developer.zendesk.com/api-reference/", publisherName: "Zendesk", integrationStatus: "directory-only", integrationType: "app" },
  { id: "intercom", name: "Intercom", description: "Manage customer support conversations, contacts and knowledge content.", category: "Customer Support", domain: "intercom.com", homepageUrl: "https://www.intercom.com/", sourceUrl: "https://developers.intercom.com/docs/references/rest-api/api.intercom.io", publisherName: "Intercom", integrationStatus: "directory-only", integrationType: "app" },
  { id: "freshdesk", name: "Freshdesk", description: "Handle customer service tickets, helpdesk contacts and support conversations.", category: "Customer Support", domain: "freshdesk.com", homepageUrl: "https://www.freshworks.com/freshdesk/", sourceUrl: "https://developers.freshdesk.com/api/", publisherName: "Freshworks", integrationStatus: "directory-only", integrationType: "app" },
  // Government & public services — official public-information/API directories.
  { id: "data-gov-in", name: "Open Government Data Platform India", description: "Discover Indian government datasets and available public data APIs.", category: "Government & Public Services", domain: "data.gov.in", homepageUrl: "https://www.data.gov.in/", sourceUrl: "https://www.data.gov.in/help", publisherName: "National Informatics Centre, Government of India", integrationStatus: "directory-only", integrationType: "app" },
  { id: "govinfo", name: "GovInfo", description: "Search official U.S. government publications, legislation and public documents.", category: "Government & Public Services", domain: "govinfo.gov", homepageUrl: "https://www.govinfo.gov/", sourceUrl: "https://www.govinfo.gov/developers", publisherName: "U.S. Government Publishing Office", integrationStatus: "directory-only", integrationType: "app" },
  { id: "api-data-gov", name: "api.data.gov", description: "Discover public APIs provided by U.S. federal government agencies.", category: "Government & Public Services", domain: "api.data.gov", homepageUrl: "https://api.data.gov/", sourceUrl: "https://api.data.gov/", publisherName: "General Services Administration", integrationStatus: "directory-only", integrationType: "app" },
  // Writing & translation — directory listings only; API credentials/runtime are not configured.
  { id: "deepl", name: "DeepL", description: "Translate text and documents between languages with DeepL services.", category: "Writing & Translation", domain: "deepl.com", homepageUrl: "https://www.deepl.com/", sourceUrl: "https://support.deepl.com/hc/en-us/articles/9773914250012-About-DeepL-API", publisherName: "DeepL SE", integrationStatus: "directory-only", integrationType: "app" },
  { id: "grammarly", name: "Grammarly", description: "Improve grammar, clarity, correctness and tone in written content.", category: "Writing & Translation", domain: "grammarly.com", homepageUrl: "https://www.grammarly.com/", sourceUrl: "https://developer.grammarly.com/", publisherName: "Grammarly", integrationStatus: "directory-only", integrationType: "app" },
  { id: "google-cloud-translation", name: "Google Cloud Translation", description: "Translate text and documents between languages using Google Cloud APIs.", category: "Writing & Translation", domain: "cloud.google.com", homepageUrl: "https://cloud.google.com/translate", sourceUrl: "https://docs.cloud.google.com/translate/docs", publisherName: "Google Cloud", integrationStatus: "directory-only", integrationType: "app" },
];

function mergePlugins(...groups: PluginItem[][]): PluginItem[] {
  const merged = new Map<string, PluginItem>();

  for (const plugin of groups.flat()) {
    const existing = merged.get(plugin.id);
    if (!existing) {
      merged.set(plugin.id, plugin);
      continue;
    }

    // A later catalogue page may omit optional fields. Keep previously
    // verified metadata instead of replacing it with undefined or empty values.
    const next: PluginItem = { ...existing };
    for (const [key, value] of Object.entries(plugin)) {
      if (value === undefined || value === null) continue;
      if (typeof value === "string" && value.trim() === "") continue;
      (next as unknown as Record<string, unknown>)[key] = value;
    }
    merged.set(plugin.id, next);
  }

  return Array.from(merged.values());
}
function getHostname(value: string): string | undefined {
  try { return new URL(value).hostname; } catch { return undefined; }
}
function makeSlug(value: string): string {
  return value.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}
function formatPluginName(pluginId: string): string {
  return pluginId
    .replace(/^(custom|mcp)-/, "")
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (character) => character.toUpperCase()) || "Installed plugin";
}
function normalizeCategory(value: unknown): LegacyPluginCategory | DirectoryCategory {
  if (typeof value !== "string") return "Other";
  const normalized = normalizeSearchText(value.replace(/[_-]/g, " "));
  const canonical = categories.find((category) => normalizeSearchText(category) === normalized);
  if (canonical) return canonical;
  const direct = legacyCategories.find((category) => normalizeSearchText(category) === normalized);
  if (direct) return direct;
  if (/productivity|mail|calendar|document|office/.test(normalized)) return "Productivity";
  if (/creativity|creative|design|image|video/.test(normalized)) return "Creativity";
  if (/developer|development|engineering|dev tools|devtool|database|devops|code/.test(normalized)) return "Developer Tools";
  if (/business|operations|crm|sales|marketing|commerce/.test(normalized)) return "Business & Operations";
  if (/data|analytics|intelligence|bi /.test(normalized)) return "Data & Analytics";
  if (/communication|messaging|email|chat|social/.test(normalized)) return "Communication";
  if (/scientific|biomedical|molecular|protein|research/.test(normalized)) return "Education & Research";
  if (/education|academic|learning|science|paper|scholar/.test(normalized)) return "Education & Research";
  if (/security|compliance|risk|privacy/.test(normalized)) return "Security";
  if (/finance|accounting|invoice|payments|banking|budget|tax/.test(normalized)) return "Finance";
  if (/health|healthcare|fitness|wellness|medical/.test(normalized)) return "Healthcare";
  if (/travel|flight|hotel|maps|route/.test(normalized)) return "Travel";
  if (/entertainment|music|podcast|games|chess/.test(normalized)) return "Entertainment";
  return "Other";
}
function getDirectoryCategory(plugin: PluginItem): DirectoryCategory {
  const rawCategory = plugin.category as string;
  const text = normalizeSearchText([
    plugin.name,
    plugin.description,
    plugin.publisherName,
    plugin.domain,
    plugin.homepageUrl,
    rawCategory,
  ].filter(Boolean).join(" "));

  // Assign narrower categories before falling back to the legacy catalogue bucket.
  if (/food|delivery|restaurant|cafe|grocery|meal|swiggy|zomato/.test(text)) return "Food & Delivery";
  if (/government|public service|\.gov\b|civic service/.test(text)) return "Government & Public Services";
  if (/customer support|help desk|helpdesk|customer service|support ticket/.test(text)) return "Customer Support";
  if (/communication|collaboration|messaging|email inbox|email management|team chat|team messages|video conferencing/.test(text)) return "Communication & Collaboration";
  if (/finance|accounting|invoice|payments|banking|budget|tax|bookkeeping|payroll|wealth management|trading platform/.test(text)) return "Finance & Accounting";
  if (/personal interest|lifestyle|daily life|wellbeing|astrology/.test(text)) return "Lifestyle";
  if (/health|fitness|wellness|medical|healthkit|oura|withings|garmin health/.test(text) || rawCategory === "Healthcare") return "Health & Fitness";
  if (/recruit|hiring|human resources|\bhr\b|job search|career|resume|indeed/.test(text)) return "HR & Recruiting";
  if (/legal|law firm|compliance|regulatory|contract management|governance/.test(text)) return "Legal & Compliance";
  if (/real estate|property listing|property management|housing|idealista/.test(text)) return "Real Estate & Property";
  if (/shopping|e commerce|ecommerce|online store|marketplace|shopee|etsy|shopify/.test(text)) return "Shopping & Commerce";
  if (/translation|translator|writing assistant|grammar|proofread|copywriting|language learning/.test(text)) return "Writing & Translation";
  if (/scientific|molecular|protein|research paper|scholarly|academic research|citation/.test(text)) return "Research & Science";
  if (/education|learning platform|course|classroom|teaching|tutorial|school|student/.test(text)) return "Education & Learning";
  if (/marketing|campaign|email marketing|social media management|ad campaign/.test(text)) return "Marketing";
  if (/sales pipeline|lead generation|customer relationship|\bcrm\b|sales workflow/.test(text)) return "Sales & CRM";
  if (/cloud infrastructure|cloud hosting|deployment|continuous integration|\bdevops\b|serverless|observability/.test(text)) return "DevOps & Cloud";
  if (/machine learning|artificial intelligence|\bai model|large language model|\bllm\b|generative ai|ai agent/.test(text)) return "AI & Machine Learning";

  // Preserve explicit canonical category values from newer catalogue providers.
  if (categories.includes(rawCategory as DirectoryCategory)) return rawCategory as DirectoryCategory;

  switch (rawCategory as LegacyPluginCategory) {
    case "Productivity": return "Productivity & Project Management";
    case "Creativity": return "Design & Creativity";
    case "Developer Tools": return "Developer Tools";
    case "Business & Operations": return "Business & Operations";
    case "Data & Analytics": return "Data & Analytics";
    case "Communication": return "Communication & Collaboration";
    case "Education & Research": return "Research & Science";
    case "Security": return "Security & Privacy";
    case "Finance": return "Finance & Accounting";
    case "Healthcare": return "Health & Fitness";
    case "Travel": return "Travel & Mobility";
    case "Entertainment": return "Media & Entertainment";
    default: return "Other";
  }
}

function getApiCategoryForDirectoryCategory(category: DirectoryCategory): LegacyPluginCategory {
  return categoryApiCompatibility[category];
}

function normalizeExternalUrl(value: unknown): string | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined;
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

function normalizeStringList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const values = value
    .map((entry) => typeof entry === "string" ? entry.trim() : "")
    .filter(Boolean);
  return values.length ? Array.from(new Set(values)) : undefined;
}

function normalizeUrlList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const urls = value.map((entry) => {
    if (typeof entry === "string") return normalizeExternalUrl(entry);
    if (entry && typeof entry === "object") {
      const item = entry as Record<string, unknown>;
      return normalizeExternalUrl(item.url ?? item.src ?? item.imageUrl ?? item.screenshotUrl);
    }
    return undefined;
  }).filter((url): url is string => Boolean(url));
  return urls.length ? Array.from(new Set(urls)) : undefined;
}

function normalizePluginApps(value: unknown): PluginAppEntry[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const apps = value.map((entry, index): PluginAppEntry | null => {
    if (typeof entry === "string") {
      const name = entry.trim();
      return name ? { id: makeSlug(name) || `app-${index + 1}`, name } : null;
    }
    if (!entry || typeof entry !== "object") return null;
    const item = entry as Record<string, unknown>;
    const name = typeof item.name === "string" ? item.name.trim() : typeof item.title === "string" ? item.title.trim() : "";
    if (!name) return null;
    const idValue = typeof item.id === "string" ? item.id : typeof item.slug === "string" ? item.slug : makeSlug(name);
    return {
      id: idValue || `app-${index + 1}`,
      name,
      description: typeof item.description === "string" && item.description.trim() ? item.description.trim() : undefined,
      logoUrl: normalizeExternalUrl(item.logoUrl ?? item.logo ?? item.iconUrl),
      websiteUrl: normalizeExternalUrl(item.websiteUrl ?? item.homepageUrl ?? item.website),
    };
  }).filter((entry): entry is PluginAppEntry => Boolean(entry));
  return apps.length ? apps : undefined;
}

function normalizePlugin(raw: unknown): PluginItem | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  const id = typeof item.id === "string" ? item.id : typeof item.slug === "string" ? item.slug : "";
  const name = typeof item.name === "string" ? item.name : typeof item.title === "string" ? item.title : "";
  if (!id || !name) return null;
  const logoCandidate = item.logoUrl ?? item.logo ?? item.iconUrl ?? item.icon;
  const homepageCandidate = item.homepageUrl ?? item.homepage ?? item.website;
  const sourceCandidate = item.sourceUrl ?? item.listingUrl ?? item.url;
  const developerValue = item.developerName ?? item.developer;
  const developerName = typeof developerValue === "string"
    ? developerValue
    : developerValue && typeof developerValue === "object" && typeof (developerValue as Record<string, unknown>).name === "string"
      ? String((developerValue as Record<string, unknown>).name)
      : undefined;
  const permissions = normalizeStringList(item.permissions) ?? [];
  return {
    id, name,
    description: typeof item.description === "string" ? item.description : "Plugin integration",
    category: normalizeCategory(item.category),
    logoUrl: typeof logoCandidate === "string" && /^https?:\/\//.test(logoCandidate) ? logoCandidate : undefined,
    logoSource: typeof item.logoSource === "string" ? item.logoSource : undefined,
    logoSlug: typeof item.logoSlug === "string" ? item.logoSlug : undefined,
    domain: typeof item.domain === "string" ? item.domain : undefined,
    homepageUrl: typeof homepageCandidate === "string" && /^https?:\/\//.test(homepageCandidate) ? homepageCandidate : undefined,
    source: typeof item.source === "string" ? item.source : undefined,
    sourceUrl: typeof sourceCandidate === "string" && /^https?:\/\//.test(sourceCandidate) ? sourceCandidate : undefined,
    publisherName: typeof item.publisherName === "string" ? item.publisherName : developerName,
    about: typeof item.about === "string" ? item.about : typeof item.overview === "string" ? item.overview : undefined,
    uses: normalizeStringList(item.uses ?? item.useCases),
    howToUse: normalizeStringList(item.howToUse ?? item.usageInstructions),
    examplePrompts: normalizeStringList(item.examplePrompts ?? item.examples ?? item.prompts),
    capabilities: normalizeStringList(item.capabilities ?? item.features),
    apps: normalizePluginApps(item.apps ?? item.appEntries),
    screenshots: normalizeUrlList(item.screenshots ?? item.previewImages ?? item.gallery),
    version: typeof item.version === "string" && item.version.trim() ? item.version.trim() : undefined,
    categories: normalizeStringList(item.categories),
    privacyPolicyUrl: normalizeExternalUrl(item.privacyPolicyUrl ?? item.privacyUrl ?? item.privacyPolicy),
    termsOfServiceUrl: normalizeExternalUrl(item.termsOfServiceUrl ?? item.termsUrl ?? item.termsOfService ?? item.terms),
    documentationUrl: normalizeExternalUrl(item.documentationUrl ?? item.docsUrl ?? item.documentation),
    supportUrl: normalizeExternalUrl(item.supportUrl ?? item.helpUrl ?? item.support),
    integrationStatus: typeof item.integrationStatus === "string" ? item.integrationStatus : "directory-only",
    permissions,
    integrationType: item.integrationType === "mcp" || item.integrationType === "custom" ? item.integrationType : "app",
    endpointUrl: typeof item.endpointUrl === "string" && /^https?:\/\//.test(item.endpointUrl) ? item.endpointUrl : undefined,
    transport: item.transport === "sse" ? "sse" : item.transport === "streamable-http" ? "streamable-http" : undefined,
    globalInstallCount:
      typeof item.globalInstallCount === "number" && Number.isFinite(item.globalInstallCount) && item.globalInstallCount >= 0
        ? item.globalInstallCount
        : undefined,
  };
}

function SearchIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="h-[18px] w-[18px]" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4.2 4.2"/></svg>;
}
function PlusIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="h-[18px] w-[18px]" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>;
}
function CloseIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="h-[17px] w-[17px]" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>;
}
function ChevronRight() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-[17px] w-[17px]" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>;
}
function ChevronLeft() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-[16px] w-[16px]" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>;
}
function ExternalLinkIcon() {
  return <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="h-3.5 w-3.5 shrink-0"><path d="M11 3h6v6"/><path d="m17 3-8 8"/><path d="M15 11v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h4"/></svg>;
}

function PluginMark({ plugin }: { plugin: PluginItem }) {
  const candidates = useMemo(() => {
    const values = [plugin.logoUrl, plugin.logoSlug ? `https://cdn.simpleicons.org/${plugin.logoSlug}` : undefined,
      plugin.domain ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(plugin.domain)}&sz=128` : undefined,
      plugin.domain ? `https://${plugin.domain}/favicon.ico` : undefined];
    return Array.from(new Set(values.filter((value): value is string => Boolean(value))));
  }, [plugin.logoUrl, plugin.logoSlug, plugin.domain]);
  const candidateKey = candidates.join("|");
  const [failureState, setFailureState] = useState({ candidateKey, index: 0 });
  const index = failureState.candidateKey === candidateKey ? failureState.index : 0;
  const current = candidates[index];
  return <span className="plugin-mark flex h-[42px] w-[42px] shrink-0 items-center justify-center overflow-hidden rounded-[13px] border border-black/[0.055] bg-white p-[7px]">{current ? <img src={current} alt={`${plugin.name} logo`} width={28} height={28} loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-contain" onError={() => setFailureState((previous) => ({ candidateKey, index: Math.min((previous.candidateKey === candidateKey ? previous.index : 0) + 1, candidates.length) }))}/> : <span className="text-[10px] font-semibold text-neutral-500">{plugin.name.slice(0, 2).toUpperCase()}</span>}</span>;
}
function PluginRow({ plugin, added, pending = false, connected = false, showInstalledStatus = false, hideToggle = false, onOpen, onToggle }: { plugin: PluginItem; added: boolean; pending?: boolean; connected?: boolean; showInstalledStatus?: boolean; hideToggle?: boolean; onOpen: () => void; onToggle: () => void | Promise<void> }) {
  return <div className="plugin-row group flex min-h-[72px] min-w-0 items-center gap-3 rounded-full border border-transparent bg-transparent px-3 py-2 transition-all duration-200 hover:border-[#e8e8e8] hover:bg-white hover:shadow-[0_3px_14px_rgba(0,0,0,0.055)] focus-within:border-[#e8e8e8] focus-within:bg-white"><button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 text-left outline-none"><PluginMark plugin={plugin}/><span className="min-w-0 flex-1"><span className="plugin-row-name block truncate text-[16px] font-semibold tracking-[-0.02em] text-[#202020]">{plugin.name}</span><span className="plugin-row-description mt-1 block truncate text-[13px] leading-5 text-neutral-500">{plugin.description}</span>{showInstalledStatus && <span className="mt-1.5 flex flex-wrap items-center gap-2 text-[10px]"><span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 font-medium text-emerald-700"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500"/>Installed</span>{connected && <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/10 px-2 py-0.5 font-medium text-sky-700"><span className="h-1.5 w-1.5 rounded-full bg-sky-500"/>Connected</span>}</span>}</span></button>{plugin.sourceUrl && <a href={plugin.sourceUrl} target="_blank" rel="noreferrer" className="hidden shrink-0 text-[9px] text-neutral-400 underline underline-offset-2 md:inline md:opacity-0 md:transition-opacity md:group-hover:opacity-100 md:group-focus-within:opacity-100">Source</a>}{!hideToggle && <button type="button" onClick={() => void onToggle()} disabled={pending} aria-label={pending ? `Updating ${plugin.name}` : added ? `Remove ${plugin.name}` : `Add ${plugin.name}`} title={pending ? "Updating plugin" : added ? "Remove plugin" : "Add plugin"} className={`plugin-row-action flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-all active:scale-95 disabled:cursor-wait disabled:opacity-50 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 ${added ? "bg-black text-white hover:bg-neutral-800" : "text-neutral-500 hover:bg-black/[0.055] hover:text-black"}`}>{pending ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-r-transparent"/> : added ? <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-[17px] w-[17px]"><path d="m5 12 4 4L19 6"/></svg> : <PlusIcon/>}</button>}</div>;
}
function PluginSkeletonRow() {
  return <div className="flex min-h-[66px] min-w-0 items-center gap-3 rounded-full border border-transparent bg-transparent px-3 py-2"><div className="h-[42px] w-[42px] shrink-0 animate-pulse rounded-[13px] bg-neutral-200"/><div className="min-w-0 flex-1 space-y-2"><div className="h-3 w-2/5 animate-pulse rounded-full bg-neutral-200"/><div className="h-2.5 w-4/5 animate-pulse rounded-full bg-neutral-100"/></div><div className="h-8 w-8 shrink-0 rounded-full"/></div>;
}
function PluginsSkeleton({ categoryView = false }: { categoryView?: boolean }) {
  return <div className="w-full pb-6 pt-5" aria-label="Loading plugins" role="status">{categoryView && <><div className="h-8 w-32 animate-pulse rounded-lg bg-neutral-200"/><div className="mt-3 h-3 w-64 animate-pulse rounded-full bg-neutral-100"/><div className="mt-5 h-[52px] w-full animate-pulse rounded-full border border-black/[0.04] bg-neutral-100"/></>}<div className="mt-9 space-y-7">{[0,1,2,3].map((section) => <section key={section}><div className="mb-2 flex items-center justify-between px-1"><div className="h-4 w-32 animate-pulse rounded-full bg-neutral-200"/><div className="h-7 w-7 animate-pulse rounded-full bg-neutral-100"/></div><div className="plugins-plugin-grid grid grid-cols-1 gap-3 lg:grid-cols-2">{[0,1,2,3].map((row) => <PluginSkeletonRow key={row}/>)}</div></section>)}</div></div>;
}

const PLUGINS_INTERFACE_THEME_CSS = String.raw`
.plugins-interface-root {
  --plugins-bg: #f7f7f7;
  --plugins-surface: #ffffff;
  --plugins-surface-raised: #ffffff;
  --plugins-text: #171717;
  --plugins-strong: #202020;
  --plugins-muted: #737373;
  --plugins-muted-soft: #a3a3a3;
  --plugins-border: #e5e5e5;
  --plugins-border-strong: #cfcfcf;
  --plugins-hover: #ffffff;
  --plugins-hover-border: #e8e8e8;
  --plugins-sticky: rgba(247, 247, 247, 0.96);
  --plugins-fade-start: rgba(247, 247, 247, 0.76);
  --plugins-fade-mid: rgba(247, 247, 247, 0.30);
  --plugins-hover-shadow: 0 3px 14px rgba(0, 0, 0, 0.055);
  --plugins-dialog-shadow: 0 20px 60px rgba(0, 0, 0, 0.15);
  --plugins-menu-shadow: 0 14px 38px rgba(0, 0, 0, 0.13);
  --plugins-button-bg: #171717;
  --plugins-button-hover-bg: #303030;
  --plugins-button-text: #ffffff;
  --plugins-subtle-surface: #f5f5f5;
  --plugins-skeleton: #e5e5e5;
  --plugins-skeleton-muted: #f3f3f3;
  --plugins-success-text: #047857;
  --plugins-info-text: #0369a1;
  color: var(--plugins-text);
  background-color: var(--plugins-bg);
  color-scheme: light;
}

/* Keep static interface copy non-selectable while preserving editable fields. */
.plugins-interface-root,
.plugins-interface-root * {
  -webkit-user-select: none;
  user-select: none;
  -webkit-user-drag: none;
}
.plugins-interface-root input,
.plugins-interface-root textarea,
.plugins-interface-root select,
.plugins-interface-root [contenteditable="true"] {
  -webkit-user-select: text !important;
  user-select: text !important;
  -webkit-user-drag: auto;
  color: var(--plugins-text);
  caret-color: currentColor;
}
.plugins-interface-root input::placeholder,
.plugins-interface-root textarea::placeholder {
  color: var(--plugins-muted-soft);
  opacity: 1;
}
.plugins-interface-root option {
  background: var(--plugins-surface);
  color: var(--plugins-text);
}

/* Surface tokens: map existing Tailwind classes onto the active app theme. */
.plugins-interface-root,
.plugins-interface-root [class~="bg-[#f7f7f7]"],
.plugins-interface-root [class~="bg-[#f7f7f7]/95"],
.plugins-interface-root [class~="bg-[#f7f7f7]/90"] {
  background-color: var(--plugins-bg) !important;
  color: var(--plugins-text) !important;
}
.plugins-interface-root [class~="bg-white"],
.plugins-interface-root [class~="bg-white/70"],
.plugins-interface-root [class~="bg-white/60"],
.plugins-interface-root [class~="bg-[#fbfbfb]"] {
  background-color: var(--plugins-surface) !important;
}
.plugins-interface-root [class~="bg-[#f2f2f2]"],
.plugins-interface-root [class~="bg-[#f1f1f1]"],
.plugins-interface-root [class~="bg-[#f3f3f3]"],
.plugins-interface-root [class~="bg-neutral-50"],
.plugins-interface-root [class~="bg-neutral-100"],
.plugins-interface-root [class~="hover:bg-neutral-50"]:hover,
.plugins-interface-root [class~="hover:bg-neutral-100"]:hover,
.plugins-interface-root [class~="hover:bg-white"]:hover,
.plugins-interface-root [class~="hover:bg-black/[0.045]"]:hover,
.plugins-interface-root [class~="hover:bg-black/[0.05]"]:hover,
.plugins-interface-root [class~="hover:bg-black/[0.055]"]:hover,
.plugins-interface-root [class~="disabled:bg-[#f3f3f3]"]:disabled {
  background-color: var(--plugins-subtle-surface) !important;
}
.plugins-interface-root [class~="hover:bg-neutral-800"]:hover {
  background-color: var(--plugins-button-hover-bg) !important;
}
.plugins-interface-root [class~="bg-neutral-400"] {
  background-color: var(--plugins-muted-soft) !important;
}
.plugins-interface-root [class~="bg-neutral-200"] {
  background-color: var(--plugins-skeleton) !important;
}
.plugins-interface-root [class~="bg-neutral-100"] {
  background-color: var(--plugins-skeleton-muted) !important;
}
.plugins-interface-root [class~="bg-[#171717]"],
.plugins-interface-root [class~="bg-black"] {
  background-color: var(--plugins-button-bg) !important;
  color: var(--plugins-button-text) !important;
}

/* Text tokens: preserve hierarchy and maintain contrast in both themes. */
.plugins-interface-root [class~="text-[#171717]"],
.plugins-interface-root [class~="text-[#181818]"],
.plugins-interface-root [class~="text-[#202020]"],
.plugins-interface-root [class~="text-[#242424]"],
.plugins-interface-root [class~="text-[#303030]"],
.plugins-interface-root [class~="text-[#333]"] {
  color: var(--plugins-strong) !important;
}
.plugins-interface-root .text-neutral-900,
.plugins-interface-root .text-neutral-800 {
  color: var(--plugins-strong) !important;
}
.plugins-interface-root .text-neutral-700,
.plugins-interface-root .text-neutral-600,
.plugins-interface-root .text-neutral-500 {
  color: var(--plugins-muted) !important;
}
.plugins-interface-root .text-neutral-400,
.plugins-interface-root [class~="text-[#c7c7c7]"] {
  color: var(--plugins-muted-soft) !important;
}
.plugins-interface-root .text-emerald-700 {
  color: var(--plugins-success-text) !important;
}
.plugins-interface-root .text-sky-700 {
  color: var(--plugins-info-text) !important;
}
.plugins-interface-root [class~="text-white"] {
  color: var(--plugins-button-text) !important;
}
.plugins-interface-root [class~="hover:text-black"]:hover {
  color: var(--plugins-strong) !important;
}
.plugins-interface-root [class~="disabled:text-[#c7c7c7]"]:disabled {
  color: var(--plugins-muted-soft) !important;
}

/* Borders and separators. */
.plugins-interface-root [class~="border-[#d4d4d4]"],
.plugins-interface-root [class~="border-[#dedede]"],
.plugins-interface-root [class~="border-[#e4e4e4]"],
.plugins-interface-root [class~="border-[#e5e5e5]"],
.plugins-interface-root [class~="border-[#e7e7e7]"],
.plugins-interface-root [class~="border-[#e8e8e8]"],
.plugins-interface-root [class~="border-[#ededed]"],
.plugins-interface-root [class~="disabled:border-[#ededed]"]:disabled,
.plugins-interface-root [class~="border-black/[0.04]"],
.plugins-interface-root [class~="border-black/[0.055]"],
.plugins-interface-root [class~="border-black/[0.07]"],
.plugins-interface-root [class~="border-black/[0.08]"],
.plugins-interface-root [class~="border-black/[0.09]"] {
  border-color: var(--plugins-border) !important;
}
.plugins-interface-root [class~="divide-black/[0.07]"] > :not([hidden]) ~ :not([hidden]) {
  border-color: var(--plugins-border) !important;
}
.plugins-interface-root [class~="focus:border-black/30"]:focus,
.plugins-interface-root [class~="focus-within:border-black/25"]:focus-within {
  border-color: var(--plugins-border-strong) !important;
}

.plugins-interface-root [class~="decoration-neutral-300"] {
  text-decoration-color: var(--plugins-border-strong) !important;
}

/* Component-specific surfaces. */
.plugins-interface-root .plugin-mark {
  background: #ffffff !important;
  border-color: var(--plugins-border) !important;
}
.plugins-interface-root .plugin-row {
  background: transparent;
  border-color: transparent;
}
.plugins-interface-root .plugin-row:hover,
.plugins-interface-root .plugin-row:focus-within {
  background: var(--plugins-hover) !important;
  border-color: var(--plugins-hover-border) !important;
  box-shadow: var(--plugins-hover-shadow) !important;
}
.plugins-interface-root .plugin-row-name {
  color: var(--plugins-strong) !important;
}
.plugins-interface-root .plugin-row-description {
  color: var(--plugins-muted) !important;
}
.plugins-interface-root .plugins-search-sticky {
  background-color: var(--plugins-sticky) !important;
}
.plugins-interface-root .plugins-search-field {
  background-color: var(--plugins-surface) !important;
  border-color: var(--plugins-border) !important;
}
.plugins-interface-root .plugins-search-fade {
  height: 28px;
  background: linear-gradient(
    to bottom,
    var(--plugins-fade-start) 0%,
    var(--plugins-fade-mid) 52%,
    transparent 100%
  ) !important;
}
.plugins-interface-root .installed-filter-button,
.plugins-interface-root .connected-filter-button {
  width: 36px;
  height: 36px;
  padding: 0 !important;
  border-radius: 9999px;
  background: transparent !important;
  border-color: var(--plugins-border) !important;
  color: var(--plugins-muted) !important;
  transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease, transform 140ms ease;
}
.plugins-interface-root .installed-filter-button:hover:not([aria-pressed="true"]),
.plugins-interface-root .connected-filter-button:hover:not([aria-pressed="true"]) {
  background: var(--plugins-subtle-surface) !important;
  color: var(--plugins-strong) !important;
}
.plugins-interface-root .installed-filter-button[aria-pressed="true"],
.plugins-interface-root .connected-filter-button[aria-pressed="true"] {
  background: var(--plugins-button-bg) !important;
  border-color: var(--plugins-button-bg) !important;
  color: var(--plugins-button-text) !important;
}
.plugins-interface-root .installed-filter-button:focus-visible,
.plugins-interface-root .connected-filter-button:focus-visible {
  outline: 2px solid var(--plugins-muted-soft);
  outline-offset: 2px;
}
.plugins-interface-root .installed-count-active {
  background-color: color-mix(in srgb, var(--plugins-button-text) 12%, transparent) !important;
  color: var(--plugins-button-text) !important;
}

/* Popovers and custom-integration dialogs. */
.plugins-interface-root [class~="shadow-[0_14px_38px_rgba(0,0,0,0.13)]"] {
  box-shadow: var(--plugins-menu-shadow) !important;
}
.plugins-interface-root [class~="shadow-[0_20px_60px_rgba(0,0,0,0.15)]"] {
  box-shadow: var(--plugins-dialog-shadow) !important;
}
.plugins-interface-root [class~="shadow-[0_2px_10px_rgba(0,0,0,0.025)]"] {
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.025) !important;
}
.plugins-interface-root [class~="bg-black/20"] {
  background-color: rgba(0, 0, 0, 0.28) !important;
}

/* Plugin detail screen foundation (Stage 3, Task 17): flat layout, no information cards. */
.plugins-interface-root .plugin-detail-page {
  min-width: 0;
}
.plugins-interface-root .plugin-detail-hero {
  min-width: 0;
  padding: 0 0 28px;
  border-bottom: 1px solid var(--plugins-border);
}
.plugins-interface-root .plugin-detail-name,
.plugins-interface-root .plugin-detail-section-title {
  color: var(--plugins-strong) !important;
}
.plugins-interface-root .plugin-detail-section-title {
  font-size: 15px;
  font-weight: 650;
  letter-spacing: -0.02em;
}
.plugins-interface-root .plugin-detail-summary {
  color: var(--plugins-muted) !important;
}
.plugins-interface-root .plugin-detail-status-chip {
  display: inline-flex;
  align-items: center;
  min-height: 34px;
  border-radius: 999px;
  padding: 0 12px;
  font-size: 11px;
  font-weight: 650;
  white-space: nowrap;
}
.plugins-interface-root .plugin-detail-status-installed {
  background: color-mix(in srgb, var(--plugins-success-text) 13%, transparent);
  color: var(--plugins-success-text);
}
.plugins-interface-root .plugin-detail-install-button {
  background: var(--plugins-button-bg) !important;
  color: var(--plugins-button-text) !important;
}
.plugins-interface-root .plugin-detail-install-button:hover:not(:disabled) {
  background: var(--plugins-button-hover-bg) !important;
}
.plugins-interface-root .plugin-detail-remove-button {
  border-color: var(--plugins-border-strong) !important;
  color: var(--plugins-strong) !important;
  background: transparent !important;
}
.plugins-interface-root .plugin-detail-remove-button:hover:not(:disabled) {
  background: var(--plugins-subtle-surface) !important;
}
.plugins-interface-root .plugin-detail-connect-button {
  border-color: var(--plugins-border-strong) !important;
  color: var(--plugins-muted-soft) !important;
  background: transparent !important;
}
.plugins-interface-root .plugin-detail-section {
  min-width: 0;
  padding: 24px 0;
  border-bottom: 1px solid var(--plugins-border);
}
.plugins-interface-root .plugin-detail-info-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 24px;
  min-width: 0;
  padding: 13px 0;
  border-bottom: 1px solid var(--plugins-border);
  font-size: 12px;
  line-height: 1.55;
}
.plugins-interface-root .plugin-detail-info-row:last-child {
  border-bottom: 0;
}
.plugins-interface-root .plugin-detail-info-row dt {
  flex: 0 0 38%;
  color: var(--plugins-muted);
}
.plugins-interface-root .plugin-detail-info-row dd {
  min-width: 0;
  color: var(--plugins-strong);
  text-align: right;
  font-weight: 550;
}
.plugins-interface-root .plugin-detail-footnote {
  color: var(--plugins-muted);
}
.plugins-interface-root .plugin-detail-link {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  max-width: 520px;
  color: var(--plugins-strong);
  font-size: 12px;
  font-weight: 550;
  text-decoration: none;
}
.plugins-interface-root .plugin-detail-link:hover {
  color: var(--plugins-muted);
  text-decoration: underline;
  text-underline-offset: 3px;
}
@container plugins-workspace (max-width: 520px) {
  .plugins-interface-root .plugin-detail-hero {
    padding-bottom: 22px;
  }
  .plugins-interface-root .plugin-detail-hero .plugin-mark {
    width: 54px;
    height: 54px;
    flex-basis: 54px;
    border-radius: 15px;
    padding: 8px;
  }
  .plugins-interface-root .plugin-detail-actions {
    width: 100%;
  }
  .plugins-interface-root .plugin-detail-actions > button {
    flex: 1 1 auto;
    min-width: 0 !important;
  }
  .plugins-interface-root .plugin-detail-info-row {
    gap: 12px;
  }
  .plugins-interface-root .plugin-detail-info-row dt {
    flex-basis: 42%;
  }
}

/* Stage 3 Task 17: flat, information-first app detail layout. Only the app preview is a framed display area. */
.plugins-interface-root .plugin-detail-page { min-width: 0; }
.plugins-interface-root .plugin-detail-hero { min-width: 0; padding: 0 0 26px; border-bottom: 1px solid var(--plugins-border); }
.plugins-interface-root .plugin-detail-name,
.plugins-interface-root .plugin-detail-section-title,
.plugins-interface-root .plugin-detail-subheading { color: var(--plugins-strong) !important; }
.plugins-interface-root .plugin-detail-section-title { font-size: 15px; font-weight: 650; letter-spacing: -0.02em; }
.plugins-interface-root .plugin-detail-subheading { font-size: 12px; font-weight: 600; }
.plugins-interface-root .plugin-detail-summary,
.plugins-interface-root .plugin-detail-muted { color: var(--plugins-muted) !important; }
.plugins-interface-root .plugin-detail-body { color: var(--plugins-text) !important; }
.plugins-interface-root .plugin-detail-status-chip { display: inline-flex; align-items: center; min-height: 34px; border-radius: 999px; padding: 0 12px; font-size: 11px; font-weight: 650; white-space: nowrap; }
.plugins-interface-root .plugin-detail-status-installed { background: color-mix(in srgb, var(--plugins-success-text) 13%, transparent); color: var(--plugins-success-text); }
.plugins-interface-root .plugin-detail-connected-label { color: var(--plugins-success-text); }
.plugins-interface-root .plugin-detail-install-button { background: var(--plugins-button-bg) !important; color: var(--plugins-button-text) !important; }
.plugins-interface-root .plugin-detail-install-button:hover:not(:disabled) { background: var(--plugins-button-hover-bg) !important; }
.plugins-interface-root .plugin-detail-remove-button,
.plugins-interface-root .plugin-detail-more-button { border-color: var(--plugins-border-strong) !important; color: var(--plugins-strong) !important; background: transparent !important; }
.plugins-interface-root .plugin-detail-remove-button:hover:not(:disabled),
.plugins-interface-root .plugin-detail-more-button:hover { background: var(--plugins-subtle-surface) !important; }
.plugins-interface-root .plugin-detail-more-menu { background: var(--plugins-surface-raised); border-color: var(--plugins-border); box-shadow: var(--plugins-menu-shadow); }
.plugins-interface-root .plugin-detail-menu-item { color: var(--plugins-strong); text-decoration: none; }
.plugins-interface-root .plugin-detail-menu-item:hover { background: var(--plugins-subtle-surface); }
.plugins-interface-root .plugin-detail-section { min-width: 0; padding: 24px 0; border-bottom: 1px solid var(--plugins-border); }
.plugins-interface-root .plugin-detail-preview { overflow: hidden; border: 1px solid var(--plugins-border); border-radius: 18px; background: var(--plugins-surface-raised); }
.plugins-interface-root .plugin-detail-preview-track { display: flex; gap: 0; overflow-x: auto; overscroll-behavior-x: contain; scroll-snap-type: x mandatory; scrollbar-width: thin; }
.plugins-interface-root .plugin-detail-preview-slide { flex: 0 0 100%; min-width: 0; margin: 0; scroll-snap-align: start; }
.plugins-interface-root .plugin-detail-preview-slide img { display: block; width: 100%; max-height: 390px; aspect-ratio: 16 / 8; object-fit: contain; background: var(--plugins-surface); }
.plugins-interface-root .plugin-detail-preview-empty { display: flex; min-height: 190px; align-items: center; justify-content: center; gap: 16px; padding: 28px; color: var(--plugins-muted); }
.plugins-interface-root .plugin-detail-preview-empty .plugin-mark { width: 54px; height: 54px; flex-basis: 54px; }
.plugins-interface-root .plugin-detail-prompt-list,
.plugins-interface-root .plugin-detail-bullet-list { display: flex; flex-direction: column; gap: 10px; padding: 0; margin-bottom: 0; list-style: none; }
.plugins-interface-root .plugin-detail-prompt-list li { padding: 11px 0; border-bottom: 1px solid var(--plugins-border); color: var(--plugins-text); font-size: 12px; line-height: 1.6; }
.plugins-interface-root .plugin-detail-prompt-list li:last-child { border-bottom: 0; }
.plugins-interface-root .plugin-detail-bullet-list li { position: relative; padding-left: 17px; color: var(--plugins-text); font-size: 12px; line-height: 1.65; }
.plugins-interface-root .plugin-detail-bullet-list li::before { position: absolute; top: 0.62em; left: 2px; width: 5px; height: 5px; border-radius: 50%; background: var(--plugins-muted-soft); content: ""; }
.plugins-interface-root .plugin-detail-ordered-list { counter-reset: plugin-usage-step; }
.plugins-interface-root .plugin-detail-ordered-list li { counter-increment: plugin-usage-step; }
.plugins-interface-root .plugin-detail-ordered-list li::before { top: 0; width: auto; height: auto; background: transparent; color: var(--plugins-muted); content: counter(plugin-usage-step) "."; font-size: 11px; }
.plugins-interface-root .plugin-detail-app-row { display: flex; min-width: 0; align-items: center; justify-content: space-between; gap: 14px; padding: 14px 0; border-bottom: 1px solid var(--plugins-border); }
.plugins-interface-root .plugin-detail-app-row:last-child { border-bottom: 0; }
.plugins-interface-root .plugin-detail-app-logo,
.plugins-interface-root .plugin-detail-app-logo-fallback { display: flex; width: 38px; height: 38px; flex: 0 0 38px; align-items: center; justify-content: center; border: 1px solid var(--plugins-border); border-radius: 11px; object-fit: contain; background: #fff; padding: 6px; }
.plugins-interface-root .plugin-detail-app-logo-fallback { color: #555; font-size: 13px; font-weight: 650; }
.plugins-interface-root .plugin-detail-app-name { color: var(--plugins-strong); font-size: 12px; font-weight: 600; }
.plugins-interface-root .plugin-detail-info-row { display: flex; align-items: flex-start; justify-content: space-between; gap: 24px; min-width: 0; padding: 13px 0; border-bottom: 1px solid var(--plugins-border); font-size: 12px; line-height: 1.55; }
.plugins-interface-root .plugin-detail-info-row:last-child { border-bottom: 0; }
.plugins-interface-root .plugin-detail-info-row dt { flex: 0 0 38%; color: var(--plugins-muted); }
.plugins-interface-root .plugin-detail-info-row dd { display: flex; min-width: 0; justify-content: flex-end; align-items: flex-start; gap: 7px; color: var(--plugins-strong); text-align: right; font-weight: 550; overflow-wrap: anywhere; }
.plugins-interface-root .plugin-detail-info-link,
.plugins-interface-root .plugin-detail-inline-link { display: inline-flex; align-items: center; justify-content: flex-end; gap: 7px; color: var(--plugins-strong); text-decoration: none; }
.plugins-interface-root .plugin-detail-info-link:hover,
.plugins-interface-root .plugin-detail-inline-link:hover { text-decoration: underline; text-underline-offset: 3px; }
.plugins-interface-root .plugin-detail-disclosure { min-width: 0; padding: 25px 0 8px; }
.plugins-interface-root .plugin-detail-disclosure .plugin-detail-section-title { font-size: 14px; }
@container plugins-workspace (max-width: 520px) {
  .plugins-interface-root .plugin-detail-hero { padding-bottom: 21px; }
  .plugins-interface-root .plugin-detail-actions { width: 100%; justify-content: flex-end; }
  .plugins-interface-root .plugin-detail-info-row { gap: 12px; }
  .plugins-interface-root .plugin-detail-info-row dt { flex-basis: 38%; }
  .plugins-interface-root .plugin-detail-preview-empty { min-height: 150px; padding: 20px; }
  .plugins-interface-root .plugin-detail-preview-slide img { min-height: 150px; aspect-ratio: 16 / 10; }
}

/* Explicit theme values are set on this root by the app-theme observer. */
.plugins-interface-root[data-theme="light"] {
  --plugins-bg: #f7f7f7;
  --plugins-surface: #ffffff;
  --plugins-surface-raised: #ffffff;
  --plugins-text: #171717;
  --plugins-strong: #202020;
  --plugins-muted: #737373;
  --plugins-muted-soft: #a3a3a3;
  --plugins-border: #e5e5e5;
  --plugins-border-strong: #cfcfcf;
  --plugins-hover: #ffffff;
  --plugins-hover-border: #e8e8e8;
  --plugins-sticky: rgba(247, 247, 247, 0.96);
  --plugins-fade-start: rgba(247, 247, 247, 0.76);
  --plugins-fade-mid: rgba(247, 247, 247, 0.30);
  --plugins-hover-shadow: 0 3px 14px rgba(0, 0, 0, 0.055);
  --plugins-dialog-shadow: 0 20px 60px rgba(0, 0, 0, 0.15);
  --plugins-menu-shadow: 0 14px 38px rgba(0, 0, 0, 0.13);
  --plugins-button-bg: #171717;
  --plugins-button-hover-bg: #303030;
  --plugins-button-text: #ffffff;
  --plugins-subtle-surface: #f5f5f5;
  --plugins-skeleton: #e5e5e5;
  --plugins-skeleton-muted: #f3f3f3;
  --plugins-success-text: #047857;
  --plugins-info-text: #0369a1;
  color-scheme: light;
}
.plugins-interface-root[data-theme="dark"] {
  --plugins-bg: #111214;
  --plugins-surface: #1b1e23;
  --plugins-surface-raised: #20242b;
  --plugins-text: #f1f3f5;
  --plugins-strong: #f4f6f8;
  --plugins-muted: #b0b6c0;
  --plugins-muted-soft: #929ba8;
  --plugins-border: #373d47;
  --plugins-border-strong: #596271;
  --plugins-hover: #242830;
  --plugins-hover-border: #424956;
  --plugins-sticky: rgba(17, 18, 20, 0.97);
  --plugins-fade-start: rgba(17, 18, 20, 0.86);
  --plugins-fade-mid: rgba(17, 18, 20, 0.42);
  --plugins-hover-shadow: 0 5px 18px rgba(0, 0, 0, 0.24);
  --plugins-dialog-shadow: 0 20px 60px rgba(0, 0, 0, 0.42);
  --plugins-menu-shadow: 0 14px 38px rgba(0, 0, 0, 0.38);
  --plugins-button-bg: #f0f2f5;
  --plugins-button-hover-bg: #e1e5ea;
  --plugins-button-text: #15171a;
  --plugins-subtle-surface: #272c33;
  --plugins-skeleton: #303640;
  --plugins-skeleton-muted: #252a31;
  --plugins-success-text: #6ee7b7;
  --plugins-info-text: #7dd3fc;
  color-scheme: dark;
}

/* Stable scrolling and low-cost transitions across Installed/Connected views. */
.plugins-interface-root .plugins-workspace-scroll {
  scrollbar-gutter: stable;
  overflow-anchor: none;
  scroll-behavior: auto;
}
.plugins-interface-root .plugins-workspace-content {
  min-height: 100%;
}
.plugins-interface-root .plugins-view-transition {
  contain: paint;
  overflow-anchor: none;
}
.plugins-interface-root .plugins-view-transition[data-view="installed"],
.plugins-interface-root .plugins-view-transition[data-view="connected"] {
  animation: plugins-installed-enter 160ms cubic-bezier(0.22, 0.72, 0.2, 1) both;
}
@keyframes plugins-installed-enter {
  from { opacity: 0; transform: translate3d(0, 5px, 0); }
  to { opacity: 1; transform: translate3d(0, 0, 0); }
}
@media (prefers-reduced-motion: reduce) {
  .plugins-interface-root .plugins-view-transition[data-view="installed"],
  .plugins-interface-root .plugins-view-transition[data-view="connected"] {
    animation: none;
  }
}

/* Responsive layout is based on the Plugins workspace width. This matters when
   the chat sidebar reduces the available panel width on desktop/tablet screens. */
.plugins-interface-root {
  container-name: plugins-workspace;
  container-type: inline-size;
}
.plugins-interface-root .plugins-plugin-grid {
  min-width: 0;
  grid-template-columns: minmax(0, 1fr);
}
.plugins-interface-root .plugins-carousel-card {
  width: min(86cqw, 390px);
  min-width: 0;
}
.plugins-interface-root .plugin-row,
.plugins-interface-root .plugin-row > button,
.plugins-interface-root .plugin-row-name,
.plugins-interface-root .plugin-row-description {
  min-width: 0;
}
.plugins-interface-root .plugin-row-action {
  flex: 0 0 36px;
}
.plugins-interface-root .plugins-add-menu {
  max-width: calc(100cqw - 24px);
}
.plugins-interface-root .plugin-dialog-overlay {
  padding: max(12px, env(safe-area-inset-top)) max(12px, env(safe-area-inset-right)) max(12px, env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left));
}
.plugins-interface-root .plugin-dialog-panel {
  max-height: min(100%, calc(100dvh - 24px));
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
}

@container plugins-workspace (min-width: 760px) {
  .plugins-interface-root .plugins-plugin-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@container plugins-workspace (max-width: 759px) {
  .plugins-interface-root .plugins-workspace-content {
    max-width: none;
    padding-right: 20px !important;
    padding-left: 20px !important;
  }
  .plugins-interface-root .plugins-search-sticky {
    margin-right: -20px !important;
    margin-left: -20px !important;
    padding-right: 20px !important;
    padding-left: 20px !important;
  }
  .plugins-interface-root .plugins-detail-toolbar {
    padding-right: 20px !important;
    padding-left: 20px !important;
  }
  .plugins-interface-root .plugins-detail-content {
    padding-right: 20px !important;
    padding-left: 20px !important;
  }
  .plugins-interface-root .plugins-plugin-grid {
    grid-template-columns: minmax(0, 1fr) !important;
  }
  .plugins-interface-root .plugin-detail-header {
    flex-direction: column !important;
    align-items: stretch !important;
  }
  .plugins-interface-root .plugin-detail-actions {
    width: 100%;
  }
  .plugins-interface-root .plugin-detail-actions > button {
    flex: 1 1 0;
    min-width: 0 !important;
  }
}

@container plugins-workspace (max-width: 520px) {
  .plugins-interface-root .plugins-workspace-content {
    padding-right: 14px !important;
    padding-left: 14px !important;
    padding-top: 18px !important;
    padding-bottom: 32px !important;
  }
  .plugins-interface-root .plugins-search-sticky {
    margin-right: -14px !important;
    margin-left: -14px !important;
    padding-right: 14px !important;
    padding-left: 14px !important;
  }
  .plugins-interface-root .plugins-detail-toolbar {
    padding-right: 14px !important;
    padding-left: 14px !important;
  }
  .plugins-interface-root .plugins-detail-content {
    padding-right: 14px !important;
    padding-left: 14px !important;
    padding-top: 24px !important;
  }
  .plugins-interface-root .plugins-page-header {
    align-items: center;
    gap: 10px;
  }
  .plugins-interface-root .plugins-page-title {
    font-size: 23px !important;
    line-height: 1.15;
    overflow-wrap: anywhere;
  }
  .plugins-interface-root .plugins-page-actions {
    gap: 6px;
  }
  .plugins-interface-root .plugins-category-heading {
    flex-wrap: wrap;
    row-gap: 4px;
  }
  .plugins-interface-root .plugins-category-heading h2 {
    flex: 0 1 auto;
    overflow-wrap: anywhere;
  }
  .plugins-interface-root .plugins-carousel-heading {
    align-items: flex-start;
    flex-wrap: wrap;
    row-gap: 8px;
  }
  .plugins-interface-root .plugins-carousel-heading > :last-child {
    margin-left: auto;
  }
  .plugins-interface-root .plugin-row {
    gap: 10px;
    padding-right: 8px;
    padding-left: 8px;
  }
  .plugins-interface-root .plugin-row-name {
    font-size: 15px;
  }
  .plugins-interface-root .plugin-row-description {
    white-space: normal;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    overflow: hidden;
  }
  .plugins-interface-root .plugin-mark {
    width: 38px;
    height: 38px;
    flex-basis: 38px;
  }
  .plugins-interface-root .installed-filter-button,
  .plugins-interface-root .connected-filter-button {
    width: 34px;
    height: 34px;
    flex-basis: 34px;
  }
  .plugins-interface-root .plugins-add-menu {
    width: min(246px, calc(100cqw - 28px));
  }
  .plugins-interface-root .plugin-dialog-panel {
    padding: 20px !important;
    border-radius: 18px !important;
  }
  .plugins-interface-root .plugin-dialog-panel form > div:last-child {
    flex-wrap: wrap;
  }
  .plugins-interface-root .plugin-dialog-panel form > div:last-child > button {
    flex: 1 1 100px;
  }
}

@container plugins-workspace (max-width: 360px) {
  .plugins-interface-root .plugins-workspace-content {
    padding-right: 10px !important;
    padding-left: 10px !important;
  }
  .plugins-interface-root .plugins-search-sticky {
    margin-right: -10px !important;
    margin-left: -10px !important;
    padding-right: 10px !important;
    padding-left: 10px !important;
  }
  .plugins-interface-root .plugins-detail-toolbar,
  .plugins-interface-root .plugins-detail-content {
    padding-right: 10px !important;
    padding-left: 10px !important;
  }
  .plugins-interface-root .plugins-page-title {
    font-size: 21px !important;
  }
  .plugins-interface-root .plugins-search-field {
    gap: 5px;
    padding-right: 8px;
    padding-left: 10px;
  }
  .plugins-interface-root .installed-filter-button,
  .plugins-interface-root .connected-filter-button {
    width: 31px;
    height: 31px;
    flex-basis: 31px;
  }
  .plugins-interface-root .installed-filter-button svg,
  .plugins-interface-root .connected-filter-button svg {
    width: 16px;
    height: 16px;
  }
  .plugins-interface-root .plugins-carousel-card {
    width: min(88cqw, 390px);
  }
  .plugins-interface-root .plugin-detail-actions {
    gap: 6px;
  }
  .plugins-interface-root .plugin-detail-actions > button {
    padding-right: 10px !important;
    padding-left: 10px !important;
    font-size: 10px;
  }
}

/* Reveal row actions on touch devices; hover-only controls are not discoverable there. */
@media (hover: none), (pointer: coarse) {
  .plugins-interface-root .plugin-row-action {
    opacity: 1 !important;
  }
}

@media (max-width: 420px) {
  .plugins-interface-root .plugin-dialog-overlay {
    padding: 10px !important;
  }
  .plugins-interface-root .plugin-dialog-panel {
    max-height: calc(100dvh - 20px);
  }
}

/* Final responsive hardening for narrow chat panes and touch-first devices. */
.plugins-interface-root,
.plugins-interface-root * {
  box-sizing: border-box;
}
.plugins-interface-root {
  width: 100%;
  min-width: 0;
  max-width: 100%;
}
.plugins-interface-root .plugins-workspace-scroll,
.plugins-interface-root .plugins-detail-scroll,
.plugins-interface-root .plugins-workspace-content,
.plugins-interface-root .plugins-detail-content,
.plugins-interface-root .plugins-plugin-grid,
.plugins-interface-root .plugins-plugin-grid > * {
  min-width: 0;
  max-width: 100%;
}
.plugins-interface-root .plugins-workspace-scroll,
.plugins-interface-root .plugins-detail-scroll {
  overflow-x: hidden;
  overscroll-behavior-x: none;
  -webkit-overflow-scrolling: touch;
}
.plugins-interface-root .plugin-row {
  width: 100%;
  max-width: 100%;
}
.plugins-interface-root .plugin-row > button:first-child {
  flex: 1 1 0%;
  min-width: 0;
}
.plugins-interface-root .plugin-row-action {
  min-width: 36px;
  min-height: 36px;
}
.plugins-interface-root .plugin-dialog-panel {
  width: 100%;
  min-width: 0;
  max-width: min(430px, 100%);
}

@container plugins-workspace (max-width: 520px) {
  .plugins-interface-root .plugins-page-header {
    flex-wrap: wrap;
    align-items: center;
  }
  .plugins-interface-root .plugins-page-title {
    flex: 1 1 150px;
  }
  .plugins-interface-root .plugins-page-actions {
    flex: 0 0 auto;
  }
  .plugins-interface-root .plugin-row {
    min-height: 72px;
    border-radius: 22px;
  }
  .plugins-interface-root .plugin-row-action {
    width: 40px;
    height: 40px;
    min-width: 40px;
    min-height: 40px;
    flex-basis: 40px;
  }
  .plugins-interface-root .plugins-detail-content dl > div {
    gap: 12px;
  }
  .plugins-interface-root .plugins-detail-content dl > div > dd {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .plugins-interface-root .plugins-search-field input {
    min-width: 36px;
    font-size: 16px !important;
  }
  .plugins-interface-root .plugin-dialog-panel input,
  .plugins-interface-root .plugin-dialog-panel textarea,
  .plugins-interface-root .plugin-dialog-panel select {
    font-size: 16px !important;
  }
}

@container plugins-workspace (max-width: 360px) {
  .plugins-interface-root .plugins-page-header {
    align-items: flex-start;
  }
  .plugins-interface-root .plugins-page-title {
    flex-basis: 130px;
  }
  .plugins-interface-root .plugins-page-actions > button,
  .plugins-interface-root .plugins-page-actions > div > button {
    min-height: 38px;
  }
  .plugins-interface-root .plugin-row {
    gap: 8px;
    padding-right: 6px;
    padding-left: 6px;
  }
  .plugins-interface-root .plugin-mark {
    width: 36px;
    height: 36px;
    flex-basis: 36px;
  }
  .plugins-interface-root .plugin-row-action {
    width: 38px;
    height: 38px;
    min-width: 38px;
    min-height: 38px;
    flex-basis: 38px;
  }
  .plugins-interface-root .plugin-detail-actions > button {
    min-height: 42px;
  }
}

/* Touch targets remain discoverable without relying on hover. */
@media (hover: none), (pointer: coarse) {
  .plugins-interface-root .plugin-row-action {
    opacity: 1 !important;
  }
  .plugins-interface-root .installed-filter-button,
  .plugins-interface-root .connected-filter-button {
    min-width: 40px;
    min-height: 40px;
  }
}
`;

export default function PluginsInterface({ onBack, onPluginAction }: PluginsInterfaceProps) {
  const [plugins, setPlugins] = useState<PluginItem[]>(starterPlugins);
  const [initialLoading, setInitialLoading] = useState(true);
  const [addedPlugins, setAddedPlugins] = useState<string[]>([]);
  const [connectedPlugins, setConnectedPlugins] = useState<string[]>([]);
  const [installedPluginsLoading, setInstalledPluginsLoading] = useState(true);
  const [pendingPluginActions, setPendingPluginActions] = useState<string[]>([]);
  const [recentIds, setRecentIds] = useState<string[]>([]);
  const [selectedPlugin, setSelectedPlugin] = useState<PluginItem | null>(null);
  const [pluginMoreMenuOpen, setPluginMoreMenuOpen] = useState(false);
  const pluginMoreMenuRef = useRef<HTMLDivElement | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<DirectoryCategory | null>(null);
  const [showAllPlugins, setShowAllPlugins] = useState(false);
  const [showInstalledPlugins, setShowInstalledPlugins] = useState(false);
  const [showConnectedPlugins, setShowConnectedPlugins] = useState(false);
  const [installedSearch, setInstalledSearch] = useState("");
  const [connectedSearch, setConnectedSearch] = useState("");
  const [installedPluginsError, setInstalledPluginsError] = useState("");
  const [installedReloadKey, setInstalledReloadKey] = useState(0);
  const paginationControllerRef = useRef<AbortController | null>(null);
  const featuredCarouselRef = useRef<HTMLDivElement | null>(null);
  const featuredTrackRef = useRef<HTMLDivElement | null>(null);
  const popularCarouselRef = useRef<HTMLDivElement | null>(null);
  // Keep the intended destination while smooth scrolling is in progress. This
  // lets repeated arrow clicks queue another step instead of recalculating from
  // an intermediate scrollLeft value and appearing to do nothing.
  const featuredScrollTargetRef = useRef<number | null>(null);
  const featuredScrollResetTimerRef = useRef<number | null>(null);
  const popularScrollTargetRef = useRef<number | null>(null);
  const popularScrollResetTimerRef = useRef<number | null>(null);
  const [featuredVisibleCount, setFeaturedVisibleCount] = useState(FEATURED_INITIAL_COUNT);
  const [featuredCanScrollLeft, setFeaturedCanScrollLeft] = useState(false);
  const [featuredCanScrollRight, setFeaturedCanScrollRight] = useState(false);
  const [homeSearch, setHomeSearch] = useState("");
  const [categorySearch, setCategorySearch] = useState("");
  const [searchResults, setSearchResults] = useState<PluginItem[]>([]);
  const [categorySearchResults, setCategorySearchResults] = useState<PluginItem[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [, setSearchError] = useState("");
  const [customMenuOpen, setCustomMenuOpen] = useState(false);
  const [customEditor, setCustomEditor] = useState<"mcp" | "plugin" | null>(null);
  const [customMcpServers, setCustomMcpServers] = useState<CustomMcpServer[]>([]);
  const [categoryLoading, setCategoryLoading] = useState(false);
  const [mcpName, setMcpName] = useState("");
  const [mcpEndpoint, setMcpEndpoint] = useState("");
  const [mcpTransport, setMcpTransport] = useState<Transport>("streamable-http");
  const [customPluginName, setCustomPluginName] = useState("");
  const [customPluginDescription, setCustomPluginDescription] = useState("");
  const [customPluginCategory, setCustomPluginCategory] = useState<DirectoryCategory>("Other");
  const [customPluginWebsite, setCustomPluginWebsite] = useState("");
  const [customPluginLogo, setCustomPluginLogo] = useState("");
  const [notice, setNotice] = useState("");
  const [directoryError, setDirectoryError] = useState("");
  const [homeNextCursor, setHomeNextCursor] = useState<string | null>(null);
  const [searchNextCursor, setSearchNextCursor] = useState<string | null>(null);
  const [categoryNextCursor, setCategoryNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const pluginsRootRef = useRef<HTMLElement | null>(null);

  // Mirror ThinkClerk's explicitly selected theme onto this component root.
  // Explicit app theme markers always win over color-scheme/background inference.
  useEffect(() => {
    const root = pluginsRootRef.current;
    if (!root) return;

    const themeAttributes = [
      "data-theme",
      "data-color-theme",
      "data-color-scheme",
      "data-mode",
      "data-bs-theme",
    ];
    const markerToTheme = (value: string | null): "dark" | "light" | null => {
      const normalized = value?.trim().toLowerCase();
      if (!normalized) return null;
      if (/^(dark|dark-mode|dark-theme)$/.test(normalized)) return "dark";
      if (/^(light|light-mode|light-theme)$/.test(normalized)) return "light";
      return null;
    };

    const colorIsDark = (color: string): boolean | null => {
      const match = color.match(/rgba?\(([^)]+)\)/i);
      if (!match) return null;
      const channels = match[1]
        .split(/[\s,\/]+/)
        .map((part) => Number.parseFloat(part))
        .filter(Number.isFinite);
      if (channels.length < 3) return null;
      const alpha = channels.length >= 4 ? channels[3] : 1;
      if (alpha < 0.55) return null;
      const [red, green, blue] = channels;
      const luminance = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
      return luminance < 145;
    };

    const getAncestors = (): HTMLElement[] => {
      const elements: HTMLElement[] = [];
      for (let element = root.parentElement; element; element = element.parentElement) {
        elements.push(element);
      }
      return elements;
    };

    const detectTheme = (): "dark" | "light" => {
      const ancestors = getAncestors();

      // First pass: explicit data attributes at any app-shell level.
      for (const element of ancestors) {
        for (const attribute of themeAttributes) {
          const marker = markerToTheme(element.getAttribute(attribute));
          if (marker) return marker;
        }
      }

      // Second pass: explicit theme classes, without being overridden by a
      // nearer generic color-scheme declaration on a nested content wrapper.
      for (const element of ancestors) {
        const tokens = Array.from(element.classList).map((token) => token.toLowerCase());
        if (tokens.some((token) => /^(dark|dark-mode|dark-theme|theme-dark|darkmode)$/.test(token))) return "dark";
        if (tokens.some((token) => /^(light|light-mode|light-theme|theme-light|lightmode)$/.test(token))) return "light";
      }

      // color-scheme is only a fallback. Ignore values that advertise both
      // schemes, because those do not tell us which theme ThinkClerk selected.
      for (const element of ancestors) {
        const scheme = window.getComputedStyle(element).colorScheme.trim().toLowerCase();
        if (scheme === "dark") return "dark";
        if (scheme === "light") return "light";
      }

      // Last resort for app shells that expose no theme marker at all.
      for (const element of ancestors) {
        const isDark = colorIsDark(window.getComputedStyle(element).backgroundColor);
        if (isDark !== null) return isDark ? "dark" : "light";
      }

      return "light";
    };

    const syncTheme = () => {
      const nextTheme = detectTheme();
      if (root.dataset.theme !== nextTheme) root.dataset.theme = nextTheme;
    };

    syncTheme();

    // Observe only the app-shell ancestors that can declare the selected
    // theme; avoid a document-wide subtree observer on a busy React page.
    const observedAncestors = getAncestors();
    const observer = new MutationObserver(syncTheme);
    for (const element of observedAncestors) {
      observer.observe(element, {
        attributes: true,
        attributeFilter: ["class", "style", ...themeAttributes],
      });
    }
    window.addEventListener("resize", syncTheme);

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", syncTheme);
    };
  }, []);

  useEffect(() => {
    if (!pluginMoreMenuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!pluginMoreMenuRef.current?.contains(event.target as Node)) setPluginMoreMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPluginMoreMenuOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [pluginMoreMenuOpen]);

  const copySelectedPluginId = async () => {
    if (!selectedPlugin) return;
    try {
      await navigator.clipboard.writeText(selectedPlugin.id);
      setNotice("Plugin ID copied.");
    } catch {
      setNotice("Clipboard access is unavailable in this browser.");
    }
    setPluginMoreMenuOpen(false);
  };

  const updateFeaturedCarouselState = useCallback(() => {
    const container = featuredCarouselRef.current;
    if (!container) {
      setFeaturedCanScrollLeft(false);
      setFeaturedCanScrollRight(false);
      return;
    }

    const maxScrollLeft = Math.max(0, container.scrollWidth - container.clientWidth);
    const requestedScrollLeft = featuredScrollTargetRef.current;
    const measuredScrollLeft = requestedScrollLeft ?? container.scrollLeft;
    const currentScrollLeft = Math.max(0, Math.min(measuredScrollLeft, maxScrollLeft));

    // Keep the queued destination valid if a responsive resize changes the
    // carousel's scrollable width while an animation is running.
    if (requestedScrollLeft !== null) {
      featuredScrollTargetRef.current = currentScrollLeft;
    }

    setFeaturedCanScrollLeft((current) => {
      const next = currentScrollLeft > 2;
      return current === next ? current : next;
    });
    setFeaturedCanScrollRight((current) => {
      const next = maxScrollLeft - currentScrollLeft > 2;
      return current === next ? current : next;
    });
  }, []);

  const finishFeaturedScroll = useCallback(() => {
    if (featuredScrollResetTimerRef.current !== null) {
      window.clearTimeout(featuredScrollResetTimerRef.current);
      featuredScrollResetTimerRef.current = null;
    }
    featuredScrollTargetRef.current = null;
    updateFeaturedCarouselState();
  }, [updateFeaturedCarouselState]);

  const handleFeaturedCarouselScroll = useCallback(() => {
    updateFeaturedCarouselState();
    if (featuredScrollResetTimerRef.current !== null) {
      window.clearTimeout(featuredScrollResetTimerRef.current);
    }
    // scrollend is supported in current browsers; this short debounce is a
    // fallback so queued destinations are also cleared in older browsers.
    featuredScrollResetTimerRef.current = window.setTimeout(() => {
      featuredScrollTargetRef.current = null;
      featuredScrollResetTimerRef.current = null;
      updateFeaturedCarouselState();
    }, 180);
  }, [updateFeaturedCarouselState]);

  const interruptFeaturedScroll = useCallback(() => {
    if (featuredScrollResetTimerRef.current !== null) {
      window.clearTimeout(featuredScrollResetTimerRef.current);
      featuredScrollResetTimerRef.current = null;
    }
    // Manual wheel/drag/touch input takes precedence over the queued arrow
    // destination and resumes from the browser's actual position.
    featuredScrollTargetRef.current = null;
  }, []);

  const scrollFeaturedCarousel = (direction: -1 | 1) => {
    const container = featuredCarouselRef.current;
    const track = featuredTrackRef.current;
    if (!container || !track) return;

    const items = Array.from(track.children).filter(
      (item): item is HTMLElement => item instanceof HTMLElement,
    );
    if (items.length === 0) return;

    const maxScrollLeft = Math.max(0, container.scrollWidth - container.clientWidth);
    const baseScrollLeft = Math.max(
      0,
      Math.min(featuredScrollTargetRef.current ?? container.scrollLeft, maxScrollLeft),
    );
    const viewportLeft = container.getBoundingClientRect().left;

    // Convert each card's live viewport position into its content-space start.
    // Use the queued destination (not the intermediate animation position) to
    // determine the next item, so rapid consecutive clicks never get lost.
    const itemStarts = items.map((item) =>
      container.scrollLeft + item.getBoundingClientRect().left - viewportLeft,
    );
    let currentItemIndex = 0;
    itemStarts.forEach((start, index) => {
      if (start <= baseScrollLeft + 3) currentItemIndex = index;
    });

    const targetItemIndex = Math.max(0, Math.min(items.length - 1, currentItemIndex + direction));
    const targetScrollLeft = Math.max(0, Math.min(maxScrollLeft, itemStarts[targetItemIndex]));
    if (Math.abs(targetScrollLeft - baseScrollLeft) <= 2) {
      featuredScrollTargetRef.current = targetScrollLeft;
      updateFeaturedCarouselState();
      return;
    }

    featuredScrollTargetRef.current = targetScrollLeft;
    container.scrollTo({ left: targetScrollLeft, behavior: "smooth" });
    updateFeaturedCarouselState();
  };

  const revealMoreFeatured = () => {
    setFeaturedVisibleCount((current) => Math.min(current + FEATURED_PAGE_SIZE, featuredPlugins.length));
  };

  useEffect(() => {
    const container = featuredCarouselRef.current;
    const track = featuredTrackRef.current;

    // The carousel is conditionally mounted. Re-run this effect when switching
    // between Home, Installed and Connected views so listeners are always
    // attached to the currently mounted element.
    if (!container) {
      featuredScrollTargetRef.current = null;
      setFeaturedCanScrollLeft(false);
      setFeaturedCanScrollRight(false);
      return;
    }

    featuredScrollTargetRef.current = null;
    updateFeaturedCarouselState();
    container.addEventListener("scroll", handleFeaturedCarouselScroll, { passive: true });
    container.addEventListener("scrollend", finishFeaturedScroll);
    container.addEventListener("wheel", interruptFeaturedScroll, { passive: true });
    container.addEventListener("pointerdown", interruptFeaturedScroll, { passive: true });
    container.addEventListener("touchstart", interruptFeaturedScroll, { passive: true });
    window.addEventListener("resize", updateFeaturedCarouselState);

    const observer = typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(updateFeaturedCarouselState)
      : null;
    observer?.observe(container);
    if (track) observer?.observe(track);

    let secondFrame = 0;
    const firstFrame = window.requestAnimationFrame(() => {
      updateFeaturedCarouselState();
      secondFrame = window.requestAnimationFrame(updateFeaturedCarouselState);
    });

    return () => {
      container.removeEventListener("scroll", handleFeaturedCarouselScroll);
      container.removeEventListener("scrollend", finishFeaturedScroll);
      container.removeEventListener("wheel", interruptFeaturedScroll);
      container.removeEventListener("pointerdown", interruptFeaturedScroll);
      container.removeEventListener("touchstart", interruptFeaturedScroll);
      window.removeEventListener("resize", updateFeaturedCarouselState);
      observer?.disconnect();
      window.cancelAnimationFrame(firstFrame);
      if (secondFrame) window.cancelAnimationFrame(secondFrame);
      if (featuredScrollResetTimerRef.current !== null) {
        window.clearTimeout(featuredScrollResetTimerRef.current);
        featuredScrollResetTimerRef.current = null;
      }
      featuredScrollTargetRef.current = null;
    };
  }, [
    updateFeaturedCarouselState,
    handleFeaturedCarouselScroll,
    finishFeaturedScroll,
    interruptFeaturedScroll,
    featuredVisibleCount,
    initialLoading,
    homeSearch,
    selectedCategory,
    selectedPlugin,
    showAllPlugins,
    showInstalledPlugins,
    showConnectedPlugins,
  ]);

  const scrollPopularCarousel = (direction: -1 | 1) => {
    const container = popularCarouselRef.current;
    if (!container) return;
    const maxScrollLeft = Math.max(0, container.scrollWidth - container.clientWidth);
    const baseScrollLeft = Math.max(
      0,
      Math.min(popularScrollTargetRef.current ?? container.scrollLeft, maxScrollLeft),
    );
    const step = Math.max(300, Math.round(container.clientWidth * 0.78));
    const targetScrollLeft = Math.max(0, Math.min(maxScrollLeft, baseScrollLeft + direction * step));
    popularScrollTargetRef.current = targetScrollLeft;
    container.scrollTo({ left: targetScrollLeft, behavior: "smooth" });
  };

  useEffect(() => {
    const container = popularCarouselRef.current;
    if (!container) {
      popularScrollTargetRef.current = null;
      return;
    }

    const finish = () => {
      if (popularScrollResetTimerRef.current !== null) {
        window.clearTimeout(popularScrollResetTimerRef.current);
        popularScrollResetTimerRef.current = null;
      }
      popularScrollTargetRef.current = null;
    };
    const onScroll = () => {
      if (popularScrollResetTimerRef.current !== null) {
        window.clearTimeout(popularScrollResetTimerRef.current);
      }
      popularScrollResetTimerRef.current = window.setTimeout(finish, 180);
    };
    const onManualInput = () => {
      finish();
    };

    container.addEventListener("scroll", onScroll, { passive: true });
    container.addEventListener("scrollend", finish);
    container.addEventListener("wheel", onManualInput, { passive: true });
    container.addEventListener("pointerdown", onManualInput, { passive: true });
    container.addEventListener("touchstart", onManualInput, { passive: true });

    return () => {
      container.removeEventListener("scroll", onScroll);
      container.removeEventListener("scrollend", finish);
      container.removeEventListener("wheel", onManualInput);
      container.removeEventListener("pointerdown", onManualInput);
      container.removeEventListener("touchstart", onManualInput);
      finish();
    };
  }, [
    initialLoading,
    homeSearch,
    selectedCategory,
    selectedPlugin,
    showAllPlugins,
    showInstalledPlugins,
    showConnectedPlugins,
    plugins,
  ]);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    const startedAt = Date.now();
    let hydrationTimer: number | undefined;
    try {
      const parsedRecent: unknown = JSON.parse(localStorage.getItem(RECENTS_KEY) || "[]");
      const restoredRecentIds = Array.isArray(parsedRecent) ? parsedRecent.filter((id): id is string => typeof id === "string").slice(0, 12) : [];
      const parsedCustom: unknown = JSON.parse(localStorage.getItem(CUSTOM_PLUGINS_KEY) || "[]");
      const restoredCustom = Array.isArray(parsedCustom) ? parsedCustom.map(normalizePlugin).filter((item): item is PluginItem => Boolean(item)) : [];
      const parsedMcp: unknown = JSON.parse(localStorage.getItem(MCP_SERVERS_KEY) || "[]");
      const restoredMcp: CustomMcpServer[] = Array.isArray(parsedMcp) ? parsedMcp.filter((entry): entry is CustomMcpServer => Boolean(entry && typeof entry === "object" && typeof (entry as CustomMcpServer).id === "string" && typeof (entry as CustomMcpServer).name === "string" && typeof (entry as CustomMcpServer).endpointUrl === "string")) : [];
      const restoredMcpPlugins: PluginItem[] = restoredMcp.map((server) => ({ id: server.id, name: server.name, description: `Custom MCP server · ${server.transport}`, category: "Other", integrationType: "mcp", endpointUrl: server.endpointUrl, transport: server.transport, domain: getHostname(server.endpointUrl), integrationStatus: "local-only" }));
      hydrationTimer = window.setTimeout(() => { if (!cancelled) { setRecentIds(restoredRecentIds); setCustomMcpServers(restoredMcp); setPlugins((current) => mergePlugins(current, [...restoredCustom, ...restoredMcpPlugins])); } }, 0);
    } catch { /* Browser storage is optional; keep the in-memory catalogue. */ }
    const loadCatalog = async () => {
      try {
        const response = await fetch(`${BACKEND_URL}/api/plugins/catalog?limit=${DIRECTORY_PAGE_SIZE}`, { method: "GET", cache: "no-store", signal: controller.signal });
        const payload = (await response.json()) as CatalogResponse;
        if (!response.ok || !payload.success || !Array.isArray(payload.plugins)) throw new Error(payload.error || "Live plugin catalogue is not configured.");
        const incoming = payload.plugins.map(normalizePlugin).filter((item): item is PluginItem => Boolean(item));
        if (!cancelled) {
          setPlugins((current) => mergePlugins(starterPlugins, current, incoming));
          setHomeNextCursor(typeof payload.nextCursor === "string" && payload.nextCursor.length > 0 ? payload.nextCursor : null);
          setDirectoryError("");
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        if (!cancelled) { setPlugins((current) => mergePlugins(starterPlugins, current)); setDirectoryError(error instanceof Error ? error.message : "Marketplace is not connected."); }
      } finally {
        const elapsed = Date.now() - startedAt;
        window.setTimeout(() => { if (!cancelled) setInitialLoading(false); }, Math.max(0, 650 - elapsed));
      }
    };
    void loadCatalog();
    return () => { cancelled = true; controller.abort(); if (hydrationTimer !== undefined) window.clearTimeout(hydrationTimer); };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setInstalledPluginsLoading(true);
    setInstalledPluginsError("");

    const loadInstalledPlugins = async () => {
      try {
        const payload = await backendRequest<InstalledPluginsResponse>("/api/plugins/installed");
        if (cancelled) return;
        if (!Array.isArray(payload.plugins)) {
          throw new Error("The installed plugins endpoint returned an invalid response.");
        }
        const installedRecords = payload.plugins.filter((plugin) => plugin.installed !== false);
        const ids = Array.from(new Set(installedRecords.map((plugin) => plugin.pluginId || plugin.id).filter((id): id is string => typeof id === "string" && id.trim().length > 0)));
        const connectedIds = Array.from(new Set(installedRecords.filter((plugin) => plugin.connected === true).map((plugin) => plugin.pluginId || plugin.id).filter((id): id is string => typeof id === "string" && id.trim().length > 0)));
        setAddedPlugins(ids);
        setConnectedPlugins(connectedIds);
        setInstalledPluginsError("");
      } catch (error) {
        if (!cancelled) {
          console.warn("Could not load installed plugins:", error);
          setInstalledPluginsError(error instanceof Error ? error.message : "Could not load your installed plugins.");
        }
      } finally {
        if (!cancelled) setInstalledPluginsLoading(false);
      }
    };

    void loadInstalledPlugins();
    return () => { cancelled = true; };
  }, [installedReloadKey]);

  useEffect(() => {
    if (!selectedCategory || initialLoading) return;
    let cancelled = false;
    const controller = new AbortController();
    const query = categorySearch.trim();
    const normalizedQuery = normalizeSearchText(query);
    setCategorySearchResults([]);
    setCategoryLoading(true);
    setCategoryNextCursor(null);

    // Keep one-character category queries local; wait for a stable two-character query before calling the API.
    if (normalizedQuery.length === 1) {
      setCategoryLoading(false);
      return () => { cancelled = true; controller.abort(); };
    }

    const params = new URLSearchParams({
      limit: String(DIRECTORY_PAGE_SIZE),
      category: getApiCategoryForDirectoryCategory(selectedCategory),
    });
    if (query) params.set("search", query);
    const loadCategoryCatalog = async () => {
      try {
        const response = await fetch(`${BACKEND_URL}/api/plugins/catalog?${params.toString()}`, { cache: "no-store", signal: controller.signal });
        const payload = (await response.json()) as CatalogResponse;
        if (!response.ok || !payload.success || !Array.isArray(payload.plugins)) throw new Error(payload.error || "Could not load this category.");
        const incoming = payload.plugins.map(normalizePlugin).filter((item): item is PluginItem => Boolean(item));
        if (!cancelled) {
          setCategorySearchResults(incoming);
          setPlugins((current) => mergePlugins(current, incoming));
          setCategoryNextCursor(typeof payload.nextCursor === "string" && payload.nextCursor.length > 0 ? payload.nextCursor : null);
          setDirectoryError("");
        }
      } catch (error) {
        if (!controller.signal.aborted && !cancelled) {
          setDirectoryError(error instanceof Error ? error.message : "Could not load this category.");
        }
      } finally {
        if (!cancelled) setCategoryLoading(false);
      }
    };

    const timer = window.setTimeout(() => { void loadCategoryCatalog(); }, query ? 320 : 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [selectedCategory, initialLoading, categorySearch]);

  useEffect(() => {
    const query = homeSearch.trim();
    const normalizedQuery = normalizeSearchText(query);
    if (initialLoading) return;

    if (normalizedQuery.length < 2) {
      setSearchResults([]);
      setSearchNextCursor(null);
      setSearchLoading(false);
      setSearchError("");
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    setSearchResults([]);
    setSearchNextCursor(null);
    setSearchLoading(true);
    setSearchError("");

    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams({ limit: String(DIRECTORY_PAGE_SIZE), search: query });
        const response = await fetch(`${BACKEND_URL}/api/plugins/catalog?${params.toString()}`, {
          method: "GET",
          cache: "no-store",
          signal: controller.signal,
        });
        const payload = (await response.json()) as CatalogResponse;
        if (!response.ok || !payload.success || !Array.isArray(payload.plugins)) {
          throw new Error(payload.error || "Could not search the live plugin catalogue.");
        }

        const incoming = payload.plugins.map(normalizePlugin).filter((item): item is PluginItem => Boolean(item));
        if (!cancelled) {
          setSearchResults(incoming);
          setPlugins((current) => mergePlugins(current, incoming));
          setSearchNextCursor(typeof payload.nextCursor === "string" && payload.nextCursor.length > 0 ? payload.nextCursor : null);
          setSearchError("");
        }
      } catch (error) {
        if (!controller.signal.aborted && !cancelled) {
          setSearchError(error instanceof Error ? error.message : "Plugin search failed.");
        }
      } finally {
        if (!cancelled) setSearchLoading(false);
      }
    }, 320);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [homeSearch, initialLoading]);

  const loadMore = useCallback(async () => {
    const searchQuery = homeSearch.trim();
    const isHomeSearch = !selectedCategory && normalizeSearchText(searchQuery).length >= 2;
    const cursor = selectedCategory
      ? categoryNextCursor
      : isHomeSearch
        ? searchNextCursor
        : homeNextCursor;
    if (!cursor || loadingMore) return;

    paginationControllerRef.current?.abort();
    const controller = new AbortController();
    paginationControllerRef.current = controller;
    setLoadingMore(true);

    const params = new URLSearchParams({ limit: String(DIRECTORY_PAGE_SIZE), cursor });
    if (selectedCategory) params.set("category", getApiCategoryForDirectoryCategory(selectedCategory));
    const query = selectedCategory ? categorySearch : homeSearch;
    if (query.trim()) params.set("search", query.trim());

    try {
      const response = await fetch(`${BACKEND_URL}/api/plugins/catalog?${params.toString()}`, {
        method: "GET",
        cache: "no-store",
        signal: controller.signal,
      });
      const payload = (await response.json()) as CatalogResponse;
      if (!response.ok || !payload.success || !Array.isArray(payload.plugins)) {
        throw new Error(payload.error || "Unable to load more plugins.");
      }
      if (controller.signal.aborted) return;

      const incoming = payload.plugins
        .map(normalizePlugin)
        .filter((item): item is PluginItem => Boolean(item));
      const nextCursor = typeof payload.nextCursor === "string" && payload.nextCursor.length > 0
        ? payload.nextCursor
        : null;

      // A repeated opaque cursor would otherwise let the user request the same page forever.
      if (nextCursor && nextCursor === cursor) {
        if (selectedCategory) setCategoryNextCursor(null);
        else if (isHomeSearch) setSearchNextCursor(null);
        else setHomeNextCursor(null);
        throw new Error("The directory returned a repeated page cursor. Pagination has been stopped to prevent duplicate pages.");
      }

      setPlugins((current) => mergePlugins(current, incoming));
      if (selectedCategory) {
        setCategorySearchResults((current) => mergePlugins(current, incoming));
        setCategoryNextCursor(nextCursor);
      } else if (isHomeSearch) {
        setSearchResults((current) => mergePlugins(current, incoming));
        setSearchNextCursor(nextCursor);
      } else {
        setHomeNextCursor(nextCursor);
      }
      setDirectoryError("");
    } catch (error) {
      if (!controller.signal.aborted) {
        setDirectoryError(error instanceof Error ? error.message : "Unable to load more plugins.");
      }
    } finally {
      if (paginationControllerRef.current === controller) {
        paginationControllerRef.current = null;
        setLoadingMore(false);
      }
    }
  }, [homeNextCursor, searchNextCursor, categoryNextCursor, loadingMore, selectedCategory, categorySearch, homeSearch]);

  // Stop a page request if the user changes directory scope or search context.
  useEffect(() => {
    paginationControllerRef.current?.abort();
    paginationControllerRef.current = null;
    setLoadingMore(false);
  }, [selectedCategory, showAllPlugins, categorySearch, homeSearch]);

  useEffect(() => () => {
    paginationControllerRef.current?.abort();
  }, []);

  const rememberPlugin = (pluginId: string) => {
    setRecentIds((current) => {
      const next = [pluginId, ...current.filter((id) => id !== pluginId)].slice(0, 12);
      try { localStorage.setItem(RECENTS_KEY, JSON.stringify(next)); } catch { /* Keep in memory. */ }
      return next;
    });
  };
  const openPlugin = (plugin: PluginItem) => {
    rememberPlugin(plugin.id);
    setPluginMoreMenuOpen(false);
    setSelectedPlugin(plugin);
    setNotice("");
  };

  const togglePlugin = async (plugin: PluginItem) => {
    const isAdded = addedPlugins.includes(plugin.id);
    if (pendingPluginActions.includes(plugin.id)) return;
    const localOnly = plugin.integrationType === "custom" || plugin.id.startsWith("custom-") || (plugin.integrationType === "mcp" && !plugin.source);
    if (localOnly && !isAdded) { setNotice("This custom integration must be registered with the backend before it can be installed."); return; }
    setPendingPluginActions((current) => [...current, plugin.id]);
    try {
      const result = await backendRequest<InstalledPluginUpdateResponse>(`/api/plugins/installed/${encodeURIComponent(plugin.id)}`, { method: "PUT", body: JSON.stringify({ installed: !isAdded }) });
      if (typeof result.installed !== "boolean") throw new Error("The backend returned an invalid installation status.");
      const installed = result.installed;
      setAddedPlugins((current) => installed ? (current.includes(plugin.id) ? current : [...current, plugin.id]) : current.filter((id) => id !== plugin.id));
      setConnectedPlugins((current) => {
        if (!installed || result.connected !== true) return current.filter((id) => id !== plugin.id);
        return current.includes(plugin.id) ? current : [...current, plugin.id];
      });
      rememberPlugin(plugin.id);
      onPluginAction?.(plugin.id, installed ? "add" : "remove");
      setNotice(`${plugin.name} successfully ${installed ? "installed" : "removed"}.`);
    } catch (error) { setNotice(error instanceof Error ? error.message : "Could not update this plugin."); }
    finally { setPendingPluginActions((current) => current.filter((id) => id !== plugin.id)); }
  };

  const recentPlugins = useMemo(() => {
    const all = new Map(mergePlugins(starterPlugins, plugins).map((plugin) => [plugin.id, plugin]));
    return recentIds.map((id) => all.get(id)).filter((plugin): plugin is PluginItem => Boolean(plugin));
  }, [recentIds, plugins]);

  const featuredPlugins = useMemo(() => {
    const catalogue = new Map(mergePlugins(starterPlugins, plugins).map((plugin) => [plugin.id, plugin]));
    return FEATURED_PLUGIN_IDS
      .map((id) => catalogue.get(id))
      .filter((plugin): plugin is PluginItem => Boolean(plugin));
  }, [plugins]);
  const visibleFeaturedPlugins = useMemo(
    () => featuredPlugins.slice(0, featuredVisibleCount),
    [featuredPlugins, featuredVisibleCount],
  );
  const hasMoreFeaturedPlugins = featuredVisibleCount < featuredPlugins.length;

  // Popular is ranked only when the API supplies a platform-wide installation
  // count. Per-user installed state is deliberately not used as a popularity proxy.
  const popularPlugins = useMemo(() => {
    return mergePlugins(starterPlugins, plugins)
      .filter((plugin) => typeof plugin.globalInstallCount === "number" && plugin.globalInstallCount > 0)
      .sort((a, b) => (b.globalInstallCount ?? 0) - (a.globalInstallCount ?? 0))
      .slice(0, 8);
  }, [plugins]);

  const installedPluginItems = useMemo(() => {
    const catalogue = new Map(mergePlugins(starterPlugins, plugins).map((plugin) => [plugin.id, plugin]));
    return addedPlugins.map((pluginId) => catalogue.get(pluginId) ?? ({
      id: pluginId,
      name: formatPluginName(pluginId),
      description: "Installed in your ThinkClerk account.",
      category: "Other" as const,
      integrationStatus: "installed",
      integrationType: pluginId.startsWith("mcp-") ? "mcp" as const : pluginId.startsWith("custom-") ? "custom" as const : "app" as const,
    }));
  }, [addedPlugins, plugins]);
  const normalizedInstalledSearch = normalizeSearchText(installedSearch);
  const filteredInstalledPlugins = useMemo(() => {
    if (!normalizedInstalledSearch) return installedPluginItems;
    return installedPluginItems.filter((plugin) => matchesPluginSearch(plugin, installedSearch));
  }, [installedPluginItems, normalizedInstalledSearch, installedSearch]);

  const connectedPluginItems = useMemo(() => {
    const catalogue = new Map(mergePlugins(starterPlugins, plugins).map((plugin) => [plugin.id, plugin]));
    return connectedPlugins.map((pluginId) => catalogue.get(pluginId) ?? ({
      id: pluginId,
      name: formatPluginName(pluginId),
      description: "Connected to your ThinkClerk account.",
      category: "Other" as const,
      integrationStatus: "connected",
      integrationType: pluginId.startsWith("mcp-") ? "mcp" as const : pluginId.startsWith("custom-") ? "custom" as const : "app" as const,
    }));
  }, [connectedPlugins, plugins]);
  const normalizedConnectedSearch = normalizeSearchText(connectedSearch);
  const filteredConnectedPlugins = useMemo(() => {
    if (!normalizedConnectedSearch) return connectedPluginItems;
    return connectedPluginItems.filter((plugin) => matchesPluginSearch(plugin, connectedSearch));
  }, [connectedPluginItems, normalizedConnectedSearch, connectedSearch]);

  const normalizedHomeSearch = normalizeSearchText(homeSearch);
  const normalizedCategorySearch = normalizeSearchText(categorySearch);
  const activeHomeNextCursor = normalizedHomeSearch.length >= 2
    ? searchNextCursor
    : normalizedHomeSearch.length === 0 ? homeNextCursor : null;

  const unfilteredHomePlugins = useMemo(() => {
    if (!normalizedHomeSearch) return plugins;

    // Always search the complete starter catalogue as a local fallback. This keeps
    // seeded entries such as Google Calendar discoverable even if Firestore search
    // is temporarily unavailable or returns an incomplete page.
    const localCatalogue = mergePlugins(starterPlugins, plugins);
    const localMatches = localCatalogue.filter((plugin) => matchesPluginSearch(plugin, homeSearch));
    return mergePlugins(searchResults, localMatches);
  }, [plugins, searchResults, normalizedHomeSearch, homeSearch]);
  // Search and the full directory always show all matching/loaded plugins.
  // Integration-type, category and sorting controls are intentionally not shown.
  const homePlugins = unfilteredHomePlugins;

  const unfilteredCategoryPlugins = useMemo(() => {
    if (!selectedCategory) return [];
    const localMatches = plugins.filter((plugin) =>
      getDirectoryCategory(plugin) === selectedCategory && (!normalizedCategorySearch || matchesPluginSearch(plugin, categorySearch)),
    );
    const remoteMatches = categorySearchResults.filter((plugin) => getDirectoryCategory(plugin) === selectedCategory);
    return mergePlugins(remoteMatches, localMatches);
  }, [plugins, categorySearchResults, selectedCategory, normalizedCategorySearch, categorySearch]);
  // Category and full-directory views show their complete listings without
  // integration-type tabs, category filters, or sorting controls.
  const categoryPlugins = unfilteredCategoryPlugins;
  const openInstalledPlugins = () => {
    setSelectedCategory(null);
    setShowAllPlugins(false);
    setShowConnectedPlugins(false);
    setInstalledSearch("");
    setConnectedSearch("");
    setCustomMenuOpen(false);
    setNotice("");
    // Switch immediately using the already-loaded installed state. The
    // directory query is preserved and no new fetch is started by this click.
    setShowInstalledPlugins(true);
  };
  const openConnectedPlugins = () => {
    setSelectedCategory(null);
    setShowAllPlugins(false);
    setShowInstalledPlugins(false);
    setInstalledSearch("");
    setConnectedSearch("");
    setCustomMenuOpen(false);
    setNotice("");
    // Connected status is already part of the installed-record response.
    // No extra request is needed when this view is opened.
    setShowConnectedPlugins(true);
  };
  const openCategory = (category: DirectoryCategory) => {
    setShowInstalledPlugins(false);
    setShowConnectedPlugins(false);
    setInstalledSearch("");
    setConnectedSearch("");
    setShowAllPlugins(false);
    setCategorySearch("");
    setCategoryLoading(true);
    setCategoryNextCursor(null);
    setDirectoryError("");
    setSelectedCategory(category);
  };
  const updateCategorySearch = (value: string) => {
    setCategorySearch(value);
    setCategorySearchResults([]);
    setCategoryLoading(true);
    setCategoryNextCursor(null);
    setDirectoryError("");
  };
  const updateHomeSearch = (value: string) => {
    setHomeSearch(value);
  };
  const openAllPlugins = () => {
    setSelectedCategory(null);
    setShowInstalledPlugins(false);
    setShowConnectedPlugins(false);
    setInstalledSearch("");
    setConnectedSearch("");
    setCategorySearch("");
    setShowAllPlugins(true);
    setDirectoryError("");
  };
  const backToCategories = () => {
    setSelectedCategory(null);
    setShowInstalledPlugins(false);
    setShowConnectedPlugins(false);
    setInstalledSearch("");
    setConnectedSearch("");
    setShowAllPlugins(false);
    setCategorySearch("");
    setCategoryLoading(false);
    setCategoryNextCursor(null);
  };

  const saveMcpServer = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = mcpName.trim(); const endpoint = mcpEndpoint.trim();
    if (!name || !endpoint) return;
    let parsedUrl: URL;
    try { parsedUrl = new URL(endpoint); if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") throw new Error("Invalid protocol"); }
    catch { setNotice("Enter a valid MCP server URL beginning with http:// or https://."); return; }
    const id = `mcp-${makeSlug(name)}-${Date.now()}`;
    const server: CustomMcpServer = { id, name, endpointUrl: parsedUrl.toString(), transport: mcpTransport, createdAt: Date.now() };
    const nextServers = [server, ...customMcpServers];
    const plugin: PluginItem = { id, name, description: `Custom MCP server · ${mcpTransport}`, category: "Other", integrationType: "mcp", endpointUrl: parsedUrl.toString(), transport: mcpTransport, domain: parsedUrl.hostname, integrationStatus: "local-only" };
    setCustomMcpServers(nextServers); setPlugins((current) => mergePlugins(current, [plugin]));
    try { localStorage.setItem(MCP_SERVERS_KEY, JSON.stringify(nextServers)); } catch { setNotice("MCP server is available for this session, but browser storage was unavailable."); }
    setMcpName(""); setMcpEndpoint(""); setCustomEditor(null);
    setNotice(`${name} was saved as an MCP server configuration. It has not been connected to the ThinkClerk backend yet.`);
  };
  const saveCustomPlugin = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = customPluginName.trim(); if (!name) return;
    const website = customPluginWebsite.trim(); const logo = customPluginLogo.trim();
    const validUrl = (value: string) => { if (!value) return true; try { const url = new URL(value); return url.protocol === "https:" || url.protocol === "http:"; } catch { return false; } };
    if (!validUrl(website) || !validUrl(logo)) { setNotice("Website and logo fields must contain valid http:// or https:// URLs."); return; }
    const id = `custom-${makeSlug(name)}-${Date.now()}`;
    const plugin: PluginItem = { id, name, description: customPluginDescription.trim() || "Custom plugin integration", category: customPluginCategory, homepageUrl: website || undefined, logoUrl: logo || undefined, domain: getHostname(website), integrationType: "custom", integrationStatus: "local-only" };
    const nextCustom = [plugin, ...plugins.filter((item) => item.integrationType === "custom" && item.id !== id)];
    setPlugins((current) => mergePlugins(current, [plugin]));
    try { localStorage.setItem(CUSTOM_PLUGINS_KEY, JSON.stringify(nextCustom)); } catch { setNotice("Custom plugin is available for this session, but browser storage was unavailable."); }
    setCustomPluginName(""); setCustomPluginDescription(""); setCustomPluginCategory("Other"); setCustomPluginWebsite(""); setCustomPluginLogo(""); setCustomEditor(null);
    setNotice(`${name} was added to your local plugin directory. Runtime and authorization still need backend setup.`);
  };

  const isSelectedInstalled = selectedPlugin ? addedPlugins.includes(selectedPlugin.id) : false;
  const isSelectedConnected = selectedPlugin ? connectedPlugins.includes(selectedPlugin.id) : false;

  return (
    <main ref={pluginsRootRef} data-theme="light" className="plugins-interface-root relative flex h-full min-h-0 w-full min-w-0 select-none flex-col overflow-hidden bg-[#f7f7f7] text-[#171717]">
      <style>{PLUGINS_INTERFACE_THEME_CSS}</style>
      {selectedPlugin ? (
        <section
          className="plugins-detail-scroll flex min-h-0 flex-1 flex-col overflow-y-auto bg-[#f7f7f7] text-[#171717]"
          aria-label={`${selectedPlugin.name} plugin details`}
        >
          <header className="plugins-detail-toolbar sticky top-0 z-20 flex h-[58px] shrink-0 items-center border-b border-black/[0.07] bg-[#f7f7f7]/95 px-5 backdrop-blur-md sm:px-8">
            <div className="mx-auto flex w-full max-w-[920px] items-center">
              <button
                type="button"
                onClick={() => { setPluginMoreMenuOpen(false); setSelectedPlugin(null); }}
                className="inline-flex h-9 items-center gap-2 rounded-full px-3 text-[12px] font-medium text-neutral-600 transition-colors hover:bg-black/[0.05] hover:text-black"
              >
                <ChevronLeft />
                Back to plugins
              </button>
            </div>
          </header>

          <div className="plugin-detail-page mx-auto w-full max-w-[920px] flex-1 px-5 pb-16 pt-8 sm:px-8 sm:pt-10">
            {/* Top identity and install controls. */}
            <section className="plugin-detail-hero" aria-labelledby="plugin-detail-name">
              <div className="flex min-w-0 flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex min-w-0 items-start gap-4">
                  <PluginMark plugin={selectedPlugin} />
                  <div className="min-w-0 flex-1">
                    <h1 id="plugin-detail-name" className="plugin-detail-name text-[27px] font-semibold tracking-[-0.045em] sm:text-[32px]">
                      {selectedPlugin.name}
                    </h1>
                    {selectedPlugin.publisherName && (
                      <p className="mt-1.5 text-[12px] text-neutral-500">By {selectedPlugin.publisherName}</p>
                    )}
                    {selectedPlugin.description && (
                      <p className="plugin-detail-summary mt-2 max-w-[650px] text-[13px] leading-6 text-neutral-600">
                        {selectedPlugin.description}
                      </p>
                    )}
                    <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-neutral-500">
                      <span>{getDirectoryCategory(selectedPlugin)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{selectedPlugin.integrationType === "mcp" ? "MCP integration" : selectedPlugin.integrationType === "custom" ? "Custom integration" : "App integration"}</span>
                      {selectedPlugin.transport && <><span aria-hidden="true">·</span><span>{selectedPlugin.transport}</span></>}
                    </div>
                    {isSelectedConnected && (
                      <p className="plugin-detail-connected-label mt-2 inline-flex items-center gap-1.5 text-[11px] font-medium">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Connected
                      </p>
                    )}
                  </div>
                </div>

                <div className="plugin-detail-actions flex shrink-0 items-center gap-2 sm:pt-1">
                  {!installedPluginsLoading && isSelectedInstalled ? (
                    <>
                      <span className="plugin-detail-status-chip plugin-detail-status-installed" aria-label="Installation status: Installed">
                        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="mr-1.5 h-3.5 w-3.5"><path d="m4 10 4 4 8-8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg>
                        Installed
                      </span>
                      <button
                        type="button"
                        onClick={() => void togglePlugin(selectedPlugin)}
                        disabled={pendingPluginActions.includes(selectedPlugin.id)}
                        className="plugin-detail-remove-button inline-flex h-10 min-w-[92px] items-center justify-center rounded-full border px-4 text-[11px] font-semibold transition-colors disabled:cursor-wait disabled:opacity-50"
                      >
                        {pendingPluginActions.includes(selectedPlugin.id) ? "Removing…" : "Remove"}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void togglePlugin(selectedPlugin)}
                      disabled={installedPluginsLoading || pendingPluginActions.includes(selectedPlugin.id)}
                      className="plugin-detail-install-button inline-flex h-10 min-w-[124px] items-center justify-center rounded-full px-5 text-[11px] font-semibold transition-colors disabled:cursor-wait disabled:opacity-50"
                    >
                      {installedPluginsLoading ? "Checking…" : pendingPluginActions.includes(selectedPlugin.id) ? "Installing…" : "Install"}
                    </button>
                  )}

                  <div className="relative" ref={pluginMoreMenuRef}>
                    <button
                      type="button"
                      onClick={() => setPluginMoreMenuOpen((open) => !open)}
                      aria-label="More plugin options"
                      aria-haspopup="menu"
                      aria-expanded={pluginMoreMenuOpen}
                      className="plugin-detail-more-button inline-flex h-10 w-10 items-center justify-center rounded-full border transition-colors"
                    >
                      <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="h-[18px] w-[18px]"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg>
                    </button>
                    {pluginMoreMenuOpen && (
                      <div role="menu" aria-label="Plugin options" className="plugin-detail-more-menu absolute right-0 top-[calc(100%+8px)] z-40 w-[218px] rounded-[15px] border p-1.5">
                        <button type="button" role="menuitem" onClick={() => void copySelectedPluginId()} className="plugin-detail-menu-item flex w-full items-center justify-between rounded-[10px] px-3 py-2.5 text-left text-[11px]">
                          Copy plugin ID
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true" className="h-4 w-4"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/></svg>
                        </button>
                        {selectedPlugin.homepageUrl && (
                          <a role="menuitem" href={selectedPlugin.homepageUrl} target="_blank" rel="noopener noreferrer" onClick={() => setPluginMoreMenuOpen(false)} className="plugin-detail-menu-item flex w-full items-center justify-between rounded-[10px] px-3 py-2.5 text-[11px]">
                            Open official website <ExternalLinkIcon />
                          </a>
                        )}
                        {selectedPlugin.sourceUrl && (
                          <a role="menuitem" href={selectedPlugin.sourceUrl} target="_blank" rel="noopener noreferrer" onClick={() => setPluginMoreMenuOpen(false)} className="plugin-detail-menu-item flex w-full items-center justify-between rounded-[10px] px-3 py-2.5 text-[11px]">
                            Open original listing <ExternalLinkIcon />
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {notice && (
                <p role="status" className="mt-4 text-[11px] leading-5 text-neutral-600">
                  {notice}
                  <button type="button" onClick={() => setNotice("")} className="ml-2 font-medium text-neutral-800 underline underline-offset-2">Dismiss</button>
                </p>
              )}
            </section>

            {/* Publisher screenshots / app preview. No synthetic app UI is shown when none is supplied. */}
            <section className="plugin-detail-section" aria-labelledby="plugin-preview-heading">
              <h2 id="plugin-preview-heading" className="plugin-detail-section-title">Preview</h2>
              <div className="plugin-detail-preview mt-3">
                {selectedPlugin.screenshots?.length ? (
                  <div className="plugin-detail-preview-track" aria-label={`${selectedPlugin.name} screenshots`}>
                    {selectedPlugin.screenshots.map((imageUrl, index) => (
                      <figure key={`${imageUrl}-${index}`} className="plugin-detail-preview-slide">
                        <img src={imageUrl} alt={`${selectedPlugin.name} app preview ${index + 1}`} loading="lazy" referrerPolicy="no-referrer" />
                      </figure>
                    ))}
                  </div>
                ) : (
                  <div className="plugin-detail-preview-empty">
                    <PluginMark plugin={selectedPlugin} />
                    <div className="min-w-0">
                      <p className="text-[13px] font-semibold">{selectedPlugin.name}</p>
                      <p className="mt-1 text-[11px] leading-5">Official app screenshots or preview media have not been provided by the publisher.</p>
                    </div>
                  </div>
                )}
              </div>
              <div className="plugin-detail-examples mt-5">
                <h3 className="plugin-detail-subheading">Example prompts</h3>
                {selectedPlugin.examplePrompts?.length ? (
                  <ul className="plugin-detail-prompt-list mt-2">
                    {selectedPlugin.examplePrompts.map((prompt, index) => <li key={`${index}-${prompt}`}>{prompt}</li>)}
                  </ul>
                ) : (
                  <p className="plugin-detail-muted mt-2 text-[11px] leading-5">Example prompts have not been provided by the publisher.</p>
                )}
              </div>
            </section>

            {/* About and use guidance. */}
            <section className="plugin-detail-section" aria-labelledby="plugin-about-heading">
              <h2 id="plugin-about-heading" className="plugin-detail-section-title">About this app</h2>
              <p className="plugin-detail-body mt-3 text-[12px] leading-7">
                {selectedPlugin.about || selectedPlugin.description || "The publisher has not supplied an extended app description."}
              </p>
              {selectedPlugin.uses?.length ? (
                <div className="mt-5">
                  <h3 className="plugin-detail-subheading">What you can use it for</h3>
                  <ul className="plugin-detail-bullet-list mt-2">{selectedPlugin.uses.map((use, index) => <li key={`${index}-${use}`}>{use}</li>)}</ul>
                </div>
              ) : null}
              {selectedPlugin.howToUse?.length ? (
                <div className="mt-5">
                  <h3 className="plugin-detail-subheading">How to use</h3>
                  <ol className="plugin-detail-bullet-list plugin-detail-ordered-list mt-2">{selectedPlugin.howToUse.map((step, index) => <li key={`${index}-${step}`}>{step}</li>)}</ol>
                </div>
              ) : (
                <p className="plugin-detail-muted mt-4 text-[11px] leading-5">Step-by-step usage guidance has not been provided by the publisher.</p>
              )}
            </section>

            {/* Apps included in this listing. */}
            <section className="plugin-detail-section" aria-labelledby="plugin-apps-heading">
              <h2 id="plugin-apps-heading" className="plugin-detail-section-title">Apps</h2>
              {selectedPlugin.apps?.length ? (
                <div className="plugin-detail-app-list mt-2">
                  {selectedPlugin.apps.map((app) => (
                    <div key={app.id} className="plugin-detail-app-row">
                      <div className="flex min-w-0 items-center gap-3">
                        {app.logoUrl ? <img src={app.logoUrl} alt={`${app.name} logo`} loading="lazy" referrerPolicy="no-referrer" className="plugin-detail-app-logo" /> : <span className="plugin-detail-app-logo-fallback" aria-hidden="true">{app.name.slice(0, 1).toUpperCase()}</span>}
                        <div className="min-w-0">
                          <p className="plugin-detail-app-name">{app.name}</p>
                          {app.description && <p className="plugin-detail-muted mt-1 text-[11px] leading-5">{app.description}</p>}
                        </div>
                      </div>
                      {app.websiteUrl && <a href={app.websiteUrl} target="_blank" rel="noopener noreferrer" aria-label={`Open ${app.name} website`} className="plugin-detail-inline-link"><ExternalLinkIcon /></a>}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="plugin-detail-muted mt-3 text-[11px] leading-5">No separate app entries have been supplied for this listing.</p>
              )}
            </section>

            {/* Publisher-provided information and verified links. */}
            <section className="plugin-detail-section" aria-labelledby="plugin-information-heading">
              <h2 id="plugin-information-heading" className="plugin-detail-section-title">Information</h2>
              <dl className="plugin-detail-info-list mt-2">
                <div className="plugin-detail-info-row">
                  <dt>Capabilities</dt>
                  <dd>{selectedPlugin.capabilities?.length ? selectedPlugin.capabilities.join(", ") : "Not provided by publisher"}</dd>
                </div>
                <div className="plugin-detail-info-row">
                  <dt>Developer</dt>
                  <dd>{selectedPlugin.publisherName || "Not provided"}</dd>
                </div>
                <div className="plugin-detail-info-row">
                  <dt>Categories</dt>
                  <dd>{selectedPlugin.categories?.length ? selectedPlugin.categories.join(", ") : getDirectoryCategory(selectedPlugin)}</dd>
                </div>
                <div className="plugin-detail-info-row">
                  <dt>Version</dt>
                  <dd>{selectedPlugin.version || "Not provided"}</dd>
                </div>
                <div className="plugin-detail-info-row">
                  <dt>Website</dt>
                  <dd>
                    {selectedPlugin.homepageUrl ? <a href={selectedPlugin.homepageUrl} target="_blank" rel="noopener noreferrer" className="plugin-detail-info-link">{getHostname(selectedPlugin.homepageUrl)} <ExternalLinkIcon /></a> : selectedPlugin.domain || "Not provided"}
                  </dd>
                </div>
                <div className="plugin-detail-info-row">
                  <dt>Privacy Policy</dt>
                  <dd>
                    {selectedPlugin.privacyPolicyUrl ? <a href={selectedPlugin.privacyPolicyUrl} target="_blank" rel="noopener noreferrer" className="plugin-detail-info-link">Open Privacy Policy <ExternalLinkIcon /></a> : "Not provided"}
                  </dd>
                </div>
                <div className="plugin-detail-info-row">
                  <dt>Terms of Service</dt>
                  <dd>
                    {selectedPlugin.termsOfServiceUrl ? <a href={selectedPlugin.termsOfServiceUrl} target="_blank" rel="noopener noreferrer" className="plugin-detail-info-link">Open Terms of Service <ExternalLinkIcon /></a> : "Not provided"}
                  </dd>
                </div>
              </dl>
            </section>

            {/* Permissions are shown only when declared by the catalogue; never inferred. */}
            <section className="plugin-detail-section" aria-labelledby="plugin-permissions-heading">
              <h2 id="plugin-permissions-heading" className="plugin-detail-section-title">Permissions and data access</h2>
              {selectedPlugin.permissions?.length ? (
                <ul className="plugin-detail-bullet-list mt-3">{selectedPlugin.permissions.map((permission, index) => <li key={`${index}-${permission}`}>{permission}</li>)}</ul>
              ) : (
                <p className="plugin-detail-muted mt-3 text-[11px] leading-5">The publisher has not provided permission or data-access details for this listing.</p>
              )}
            </section>

            {/* ThinkClerk-specific disclosure. This is conditional guidance, not a claim that this listing is already connected. */}
            <section className="plugin-detail-disclosure" aria-labelledby="plugin-data-disclosure-heading">
              <h2 id="plugin-data-disclosure-heading" className="plugin-detail-section-title">Data sharing and privacy in ThinkClerk</h2>
              <p className="plugin-detail-body mt-3 text-[11px] leading-6">
                When you connect {selectedPlugin.name} to ThinkClerk, information from your conversations may be shared with the app when needed to carry out your requests. If Memory is enabled, relevant context may also be used according to your Memory and personalisation settings. The provider handles information it receives under its own Privacy Policy and Terms of Service, so review those documents before connecting. You can manage connected apps and disconnect them at any time in ThinkClerk Settings. Connected apps may involve additional privacy and security risks. Review the permissions and provider policies before sharing information.
              </p>
              <p className="plugin-detail-muted mt-3 text-[10px] leading-5">
                Learn more about connected-app data handling in ThinkClerk&apos;s privacy documentation when it becomes available.
              </p>
            </section>

            {selectedPlugin.integrationType === "mcp" && selectedPlugin.endpointUrl && (
              <section className="plugin-detail-section" aria-labelledby="plugin-mcp-endpoint-heading">
                <h2 id="plugin-mcp-endpoint-heading" className="plugin-detail-section-title">MCP endpoint</h2>
                <p className="plugin-detail-body mt-3 break-all text-[11px] leading-5">{selectedPlugin.endpointUrl}</p>
                {selectedPlugin.transport && <p className="plugin-detail-muted mt-2 text-[10px]">Transport: {selectedPlugin.transport}</p>}
              </section>
            )}
          </div>
        </section>
      ) : (
        <div className="plugins-workspace-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-width:thin] [scrollbar-color:#b8b8b8_transparent] [&::-webkit-scrollbar]:w-[6px] [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-[#b8b8b8] [&::-webkit-scrollbar-thumb]:hover:bg-[#999999]">
          <div className="plugins-workspace-content mx-auto w-full max-w-[1120px] px-8 pb-12 pt-6 max-sm:px-4 max-sm:pb-10 max-sm:pt-5">
            <header className="plugins-page-header flex items-start justify-between gap-4 pb-2">
              <h1 className="plugins-page-title min-w-0 text-[27px] font-semibold tracking-[-0.045em] text-[#181818] max-sm:text-[24px]">
                {selectedCategory || (showAllPlugins ? "All plugins" : "Plugins")}
              </h1>

              <div className="plugins-page-actions flex shrink-0 items-center gap-2 pt-0.5">
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setCustomMenuOpen((open) => !open)}
                    aria-expanded={customMenuOpen}
                    aria-label="Add integration"
                    className="inline-flex h-10 items-center gap-2 rounded-full border border-[#e5e5e5] bg-white px-4 text-[12px] font-medium text-[#242424] transition-colors hover:bg-neutral-50 active:scale-[0.98]"
                  >
                    <PlusIcon />
                    <span>Add</span>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
                      <path d="m7 10 5 5 5-5" />
                    </svg>
                  </button>

                  {customMenuOpen && (
                    <div className="plugins-add-menu absolute right-0 top-[calc(100%+9px)] z-40 w-[246px] rounded-[18px] border border-black/[0.08] bg-white p-2 shadow-[0_14px_38px_rgba(0,0,0,0.13)]">
                      <button
                        type="button"
                        onClick={() => { setCustomMenuOpen(false); setCustomEditor("mcp"); setNotice(""); }}
                        className="flex w-full items-center gap-3 rounded-[12px] px-3 py-3 text-left transition-colors hover:bg-neutral-50"
                      >
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] bg-[#f2f2f2] text-[#303030]"><PlusIcon /></span>
                        <span className="min-w-0"><span className="block text-[12px] font-semibold text-[#202020]">Custom MCP Server</span><span className="mt-1 block text-[10px] text-neutral-500">Add an MCP endpoint</span></span>
                      </button>
                      <button
                        type="button"
                        onClick={() => { setCustomMenuOpen(false); setCustomEditor("plugin"); setNotice(""); }}
                        className="flex w-full items-center gap-3 rounded-[12px] px-3 py-3 text-left transition-colors hover:bg-neutral-50"
                      >
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] bg-[#f2f2f2] text-[#303030]"><PlusIcon /></span>
                        <span className="min-w-0"><span className="block text-[12px] font-semibold text-[#202020]">Create Custom Plugin</span><span className="mt-1 block text-[10px] text-neutral-500">Add your own app entry</span></span>
                      </button>
                    </div>
                  )}
                </div>

                {onBack && (
                  <button
                    type="button"
                    onClick={onBack}
                    aria-label="Close Plugins"
                    title="Close"
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#e5e5e5] bg-white text-neutral-600 transition-colors hover:bg-neutral-50 hover:text-black active:scale-95"
                  >
                    <CloseIcon />
                  </button>
                )}
              </div>
            </header>

            {!selectedCategory && (
              <div className="plugins-search-sticky sticky top-0 z-30 -mx-8 mt-1 bg-[#f7f7f7]/90 px-8 pb-4 pt-3 backdrop-blur-xl max-sm:-mx-4 max-sm:px-4">
                <div className="plugins-search-field flex h-[52px] w-full items-center gap-2 rounded-full border border-[#e5e5e5] bg-white px-3 pl-4 shadow-[0_2px_10px_rgba(0,0,0,0.025)] transition-all duration-200 focus-within:border-black/25 focus-within:shadow-[0_0_0_3px_rgba(0,0,0,0.025)]">
                  <span className="shrink-0 text-neutral-400"><SearchIcon /></span>
                  <input
                    type="text"
                    value={showConnectedPlugins ? connectedSearch : showInstalledPlugins ? installedSearch : homeSearch}
                    onChange={(event) => showConnectedPlugins ? setConnectedSearch(event.target.value) : showInstalledPlugins ? setInstalledSearch(event.target.value) : updateHomeSearch(event.target.value)}
                    placeholder={showConnectedPlugins ? "Search connected plugins" : showInstalledPlugins ? "Search installed plugins" : "Search apps and plugins"}
                    aria-label={showConnectedPlugins ? "Search connected plugins" : showInstalledPlugins ? "Search installed plugins" : "Search apps and plugins"}
                    autoComplete="off"
                    className="select-text h-full min-w-0 flex-1 appearance-none bg-transparent px-1 text-[13px] outline-none placeholder:text-neutral-400"
                  />
                  {(showConnectedPlugins ? connectedSearch : showInstalledPlugins ? installedSearch : homeSearch) && (
                    <button type="button" onClick={() => showConnectedPlugins ? setConnectedSearch("") : showInstalledPlugins ? setInstalledSearch("") : updateHomeSearch("")} aria-label="Clear search" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-neutral-400 hover:bg-black/[0.05]">
                      <CloseIcon />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={showInstalledPlugins ? backToCategories : openInstalledPlugins}
                    aria-pressed={showInstalledPlugins}
                    aria-label={showInstalledPlugins ? "Close installed plugins" : "Open installed plugins"}
                    title="Installed plugins"
                    className="installed-filter-button inline-flex shrink-0 items-center justify-center rounded-full border active:scale-95"
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]" aria-hidden="true">
                      <rect x="4" y="4" width="16" height="16" rx="3" />
                      <path d="m8 12 2.5 2.5L16.5 8.5" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    onClick={showConnectedPlugins ? backToCategories : openConnectedPlugins}
                    aria-pressed={showConnectedPlugins}
                    aria-label={showConnectedPlugins ? "Close connected plugins" : "Open connected plugins"}
                    title="Connected plugins"
                    className="connected-filter-button inline-flex shrink-0 items-center justify-center rounded-full border active:scale-95"
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]" aria-hidden="true">
                      <path d="M8.5 7.5 6 10a4 4 0 0 0 5.66 5.66l2-2" />
                      <path d="m15.5 16.5 2.5-2.5A4 4 0 0 0 12.34 8.34l-2 2" />
                    </svg>
                  </button>
                </div>
                <div aria-hidden="true" className="plugins-search-fade pointer-events-none absolute inset-x-0 top-full h-6 bg-gradient-to-b from-[#f7f7f7]/80 via-[#f7f7f7]/45 to-transparent" />
              </div>
            )}

            {initialLoading && !showInstalledPlugins && !showConnectedPlugins ? <PluginsSkeleton categoryView={Boolean(selectedCategory)}/> : <>
            {showConnectedPlugins ? <div className="plugins-view-transition" data-view="connected">
              {installedPluginsLoading ? (
                <div className="mt-5 plugins-plugin-grid grid grid-cols-1 gap-3 lg:grid-cols-2" aria-label="Loading connected plugins" role="status">
                  {[0, 1, 2, 3].map((item) => <PluginSkeletonRow key={item} />)}
                </div>
              ) : installedPluginsError ? (
                <div className="mt-6 flex flex-col items-center justify-center gap-3 py-8 text-center">
                  <p className="text-[12px] text-neutral-500">{installedPluginsError}</p>
                  <button type="button" onClick={() => setInstalledReloadKey((current) => current + 1)} className="inline-flex h-9 items-center justify-center rounded-full bg-[#171717] px-4 text-[11px] font-semibold text-white transition-colors hover:bg-neutral-800">Try again</button>
                </div>
              ) : filteredConnectedPlugins.length > 0 ? (
                <div className="mt-5 plugins-plugin-grid grid grid-cols-1 gap-3 lg:grid-cols-2">
                  {filteredConnectedPlugins.map((plugin) => (
                    <PluginRow
                      key={plugin.id}
                      plugin={plugin}
                      added={true}
                      connected={true}
                      showInstalledStatus={true}
                      hideToggle={true}
                      pending={false}
                      onOpen={() => openPlugin(plugin)}
                      onToggle={() => undefined}
                    />
                  ))}
                </div>
              ) : (
                <div className="flex min-h-[150px] items-center justify-center px-6 text-center">
                  <p className="text-[14px] font-medium tracking-[-0.01em] text-neutral-500">{normalizedConnectedSearch ? "No plugin found" : "No connected plugins yet"}</p>
                </div>
              )}
            </div> : showInstalledPlugins ? <div className="plugins-view-transition" data-view="installed">
              {installedPluginsLoading ? (
                <div className="mt-5 plugins-plugin-grid grid grid-cols-1 gap-3 lg:grid-cols-2" aria-label="Loading installed plugins" role="status">
                  {[0, 1, 2, 3].map((item) => <PluginSkeletonRow key={item} />)}
                </div>
              ) : installedPluginsError ? (
                <div className="mt-6 flex flex-col items-center justify-center gap-3 py-8 text-center">
                  <p className="text-[12px] text-neutral-500">{installedPluginsError}</p>
                  <button type="button" onClick={() => setInstalledReloadKey((current) => current + 1)} className="inline-flex h-9 items-center justify-center rounded-full bg-[#171717] px-4 text-[11px] font-semibold text-white transition-colors hover:bg-neutral-800">Try again</button>
                </div>
              ) : filteredInstalledPlugins.length > 0 ? (
                <div className="mt-5 plugins-plugin-grid grid grid-cols-1 gap-3 lg:grid-cols-2">
                  {filteredInstalledPlugins.map((plugin) => (
                    <PluginRow
                      key={plugin.id}
                      plugin={plugin}
                      added={true}
                      pending={pendingPluginActions.includes(plugin.id)}
                      onOpen={() => openPlugin(plugin)}
                      onToggle={() => togglePlugin(plugin)}
                    />
                  ))}
                </div>
              ) : (
                <div className="flex min-h-[150px] items-center justify-center px-6 text-center">
                  <p className="text-[14px] font-medium tracking-[-0.01em] text-neutral-500">{normalizedInstalledSearch ? "No plugin found" : "No plugin yet"}</p>
                </div>
              )}
            </div> : selectedCategory ? <>
              <button type="button" onClick={backToCategories} className="mb-5 inline-flex h-8 items-center gap-1 rounded-full pr-3 text-[12px] text-neutral-500 transition-colors hover:bg-black/[0.045] hover:text-black"><ChevronLeft/>All plugins</button>
              {!normalizedCategorySearch && (
                <p className="mt-1 max-w-[720px] text-[13px] leading-6 text-neutral-500">{categoryDescriptions[selectedCategory]}</p>
              )}
              <div className="plugins-search-sticky sticky top-0 z-30 -mx-8 mt-4 bg-[#f7f7f7]/90 px-8 pb-4 pt-3 backdrop-blur-xl max-sm:-mx-4 max-sm:px-4">
                <div className="plugins-search-field flex h-[52px] w-full items-center gap-2 rounded-full border border-[#e5e5e5] bg-white px-4 shadow-[0_2px_10px_rgba(0,0,0,0.025)] transition-all duration-200 focus-within:border-black/25 focus-within:shadow-[0_0_0_3px_rgba(0,0,0,0.025)]">
                  <span className="shrink-0 text-neutral-400"><SearchIcon /></span>
                  <input type="text" value={categorySearch} onChange={(event) => updateCategorySearch(event.target.value)} placeholder={`Search ${selectedCategory} plugins`} aria-label={`Search ${selectedCategory} plugins`} autoComplete="off" className="select-text h-full min-w-0 flex-1 appearance-none bg-transparent px-1 text-[13px] outline-none placeholder:text-neutral-400" />
                  {categorySearch && <button type="button" onClick={() => updateCategorySearch("")} aria-label="Clear search" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-neutral-400 hover:bg-black/[0.05]"><CloseIcon /></button>}
                </div>
                <div aria-hidden="true" className="plugins-search-fade pointer-events-none absolute inset-x-0 top-full h-6 bg-gradient-to-b from-[#f7f7f7]/80 via-[#f7f7f7]/45 to-transparent" />
              </div>
              {!normalizedCategorySearch && (
                <div className="mb-3 mt-8 flex items-center justify-between gap-3"><h2 className="text-[18px] font-semibold">All {selectedCategory} apps &amp; plugins</h2><span className="text-[10px] text-neutral-400">{categoryLoading ? "Syncing catalogue…" : `${categoryPlugins.length} shown`}</span></div>
              )}
              {categoryLoading && categoryPlugins.length === 0 ? (
                <div className="plugins-plugin-grid grid grid-cols-1 gap-3 lg:grid-cols-2" aria-label={`Loading ${selectedCategory} plugins`} role="status">
                  {[0, 1, 2, 3, 4, 5].map((item) => <PluginSkeletonRow key={item} />)}
                </div>
              ) : categoryPlugins.length ? (
                <div className="plugins-plugin-grid grid grid-cols-1 gap-3 lg:grid-cols-2">
                  {categoryPlugins.map((plugin) => (
                    <PluginRow key={plugin.id} plugin={plugin} added={addedPlugins.includes(plugin.id)} pending={installedPluginsLoading || pendingPluginActions.includes(plugin.id)} onOpen={() => openPlugin(plugin)} onToggle={() => togglePlugin(plugin)} />
                  ))}
                </div>
              ) : !categoryLoading && !categoryNextCursor ? (
                <div className="flex min-h-[140px] items-center justify-center px-6 text-center">
                  <h2 className="text-[18px] font-semibold tracking-[-0.02em] text-[#202020]">Plugin not found</h2>
                </div>
              ) : null}
              {categoryLoading && categoryPlugins.length > 0 && !normalizedCategorySearch && (
                <p className="mt-3 text-center text-[10px] text-neutral-400">Updating directory…</p>
              )}
              {categoryNextCursor ? (
                <div className="mt-5 flex justify-center">
                  <button type="button" onClick={loadMore} disabled={loadingMore} className="inline-flex h-10 items-center justify-center gap-2 rounded-full border border-[#e4e4e4] bg-white px-5 text-[11px] font-medium hover:bg-neutral-50 disabled:opacity-50">
                    {loadingMore ? "Loading…" : "Load more plugins"}
                  </button>
                </div>
              ) : !normalizedCategorySearch && !categoryLoading && categoryPlugins.length > 0 ? (
                <p className="mt-5 text-center text-[10px] text-neutral-400">You&apos;ve reached the end of this category.</p>
              ) : null}
            </> : (showAllPlugins || Boolean(normalizedHomeSearch)) ? <>
              {showAllPlugins && !normalizedHomeSearch && (
                <button
                  type="button"
                  onClick={backToCategories}
                  className="mb-5 inline-flex h-8 items-center gap-1 rounded-full pr-3 text-[12px] text-neutral-500 transition-colors hover:bg-black/[0.045] hover:text-black"
                >
                  <ChevronLeft />
                  Back to categories
                </button>
              )}
              {!normalizedHomeSearch && (
                <>
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-[18px] font-semibold tracking-[-0.02em]">All apps and plugins</h2>
                      <p className="mt-1 text-[13px] text-neutral-500">Browse every listing currently loaded in the directory.</p>
                    </div>
                    <span className="text-[12px] text-neutral-400">{homePlugins.length} shown</span>
                  </div>
                </>
              )}
              {searchLoading && homePlugins.length === 0 ? (
                <div className="plugins-plugin-grid grid grid-cols-1 gap-3 lg:grid-cols-2" aria-label="Searching plugins" role="status">
                  {[0, 1, 2, 3].map((item) => <PluginSkeletonRow key={item} />)}
                </div>
              ) : homePlugins.length ? (
                <div className="plugins-plugin-grid grid grid-cols-1 gap-3 lg:grid-cols-2">
                  {homePlugins.map((plugin) => (
                    <PluginRow
                      key={plugin.id}
                      plugin={plugin}
                      added={addedPlugins.includes(plugin.id)}
                      pending={installedPluginsLoading || pendingPluginActions.includes(plugin.id)}
                      onOpen={() => openPlugin(plugin)}
                      onToggle={() => togglePlugin(plugin)}
                    />
                  ))}
                </div>
              ) : normalizedHomeSearch ? (
                !searchLoading ? (
                  <div className="flex min-h-[180px] items-center justify-center px-6 text-center">
                    <h2 className="text-[18px] font-semibold tracking-[-0.02em] text-[#202020]">Plugin not found</h2>
                  </div>
                ) : null
              ) : (
                <div className="flex min-h-[140px] flex-col items-center justify-center rounded-[20px] border border-dashed border-[#d4d4d4] bg-white/70 px-6 text-center">
                  <SearchIcon />
                  <h2 className="mt-3 text-[16px] font-semibold">No plugins in this view</h2>
                  <p className="mt-1 text-[13px] text-neutral-500">The directory has not returned any listings yet.</p>
                </div>
              )}
              {!normalizedHomeSearch && loadingMore && (
                <div className="mt-4 plugins-plugin-grid grid grid-cols-1 gap-3 lg:grid-cols-2" aria-label="Loading more plugins" role="status">
                  {[0, 1, 2, 3].map((item) => <PluginSkeletonRow key={item} />)}
                </div>
              )}
              {!normalizedHomeSearch && activeHomeNextCursor ? (
                <div className="mt-6 flex justify-center">
                  <button
                    type="button"
                    onClick={loadMore}
                    disabled={loadingMore}
                    className="inline-flex h-10 items-center justify-center gap-2 rounded-full border border-[#e4e4e4] bg-white px-5 text-[11px] font-medium transition-colors hover:bg-neutral-50 disabled:cursor-wait disabled:opacity-50"
                  >
                    {loadingMore && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-r-transparent" />}
                    {loadingMore ? "Loading plugins…" : "Load more plugins"}
                  </button>
                </div>
              ) : !normalizedHomeSearch && !searchLoading ? (
                <p className="mt-6 text-center text-[12px] text-neutral-400">You&apos;ve reached the end of the currently available directory.</p>
              ) : null}
            </> : <>
              <section className="mt-1"><h2 className="mb-3 text-[16px] font-semibold tracking-[-0.025em]">Recents</h2>{recentPlugins.length ? <div className="flex min-h-[48px] flex-wrap items-center gap-3">{recentPlugins.map((plugin) => <button key={plugin.id} type="button" title={plugin.name} aria-label={`Open ${plugin.name}`} onClick={() => openPlugin(plugin)} className="rounded-[13px] transition-transform hover:-translate-y-0.5 active:scale-95"><PluginMark plugin={plugin}/></button>)}</div> : <p className="py-1 text-[11px] text-neutral-400">Recently opened plugins will appear here as icons.</p>}</section>

              <section className="mt-9" aria-labelledby="featured-plugins-heading">
                <div className="plugins-carousel-heading mb-3 flex items-center justify-between gap-3 px-1">
                  <div className="min-w-0">
                    <h2 id="featured-plugins-heading" className="text-[18px] font-semibold tracking-[-0.025em]">Featured</h2>
                    <p className="mt-1 text-[12px] text-neutral-500">Hand-picked integrations to get started.</p>
                  </div>
                  {featuredPlugins.length > 1 && (
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => scrollFeaturedCarousel(-1)}
                        disabled={!featuredCanScrollLeft}
                        aria-label="Scroll featured plugins left"
                        title="Previous featured plugins"
                        className="flex h-9 w-9 items-center justify-center rounded-full border border-[#e5e5e5] bg-white text-neutral-600 transition-colors hover:bg-neutral-50 hover:text-black active:scale-95 disabled:cursor-not-allowed disabled:border-[#ededed] disabled:bg-[#f3f3f3] disabled:text-[#c7c7c7] disabled:hover:bg-[#f3f3f3]"
                      >
                        <ChevronLeft />
                      </button>
                      <button
                        type="button"
                        onClick={() => scrollFeaturedCarousel(1)}
                        disabled={!featuredCanScrollRight}
                        aria-label="Scroll featured plugins right"
                        title="Next featured plugins"
                        className="flex h-9 w-9 items-center justify-center rounded-full border border-[#e5e5e5] bg-white text-neutral-600 transition-colors hover:bg-neutral-50 hover:text-black active:scale-95 disabled:cursor-not-allowed disabled:border-[#ededed] disabled:bg-[#f3f3f3] disabled:text-[#c7c7c7] disabled:hover:bg-[#f3f3f3]"
                      >
                        <ChevronRight />
                      </button>
                    </div>
                  )}
                </div>
                {featuredPlugins.length > 0 ? (
                  <div ref={featuredCarouselRef} aria-label="Featured plugins" className="w-full overflow-x-auto overflow-y-hidden scroll-smooth snap-x snap-mandatory pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                    <div ref={featuredTrackRef} className="flex w-max min-w-full gap-3">
                      {visibleFeaturedPlugins.map((plugin) => (
                        <div key={plugin.id} className="plugins-carousel-card w-[min(86vw,390px)] shrink-0 snap-start">
                          <PluginRow
                            plugin={plugin}
                            added={addedPlugins.includes(plugin.id)}
                            pending={installedPluginsLoading || pendingPluginActions.includes(plugin.id)}
                            onOpen={() => openPlugin(plugin)}
                            onToggle={() => togglePlugin(plugin)}
                          />
                        </div>
                      ))}
                      {hasMoreFeaturedPlugins && (
                        <button
                          type="button"
                          onClick={revealMoreFeatured}
                          className="plugins-carousel-more flex min-h-[72px] w-[132px] shrink-0 snap-start items-center justify-center gap-2 rounded-full border border-[#e5e5e5] bg-white px-5 text-[13px] font-semibold text-[#333] transition-colors hover:bg-neutral-50 active:scale-[0.98]"
                          aria-label="Load more featured plugins"
                        >
                          More
                          <ChevronRight />
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <p className="py-2 text-[12px] text-neutral-400">Featured plugins will appear when curated listings are available.</p>
                )}
              </section>

              <section className="mt-8" aria-labelledby="popular-plugins-heading">
                <div className="plugins-carousel-heading mb-3 flex items-center justify-between gap-3 px-1">
                  <h2 id="popular-plugins-heading" className="text-[18px] font-semibold tracking-[-0.025em]">Popular</h2>
                  {popularPlugins.length > 1 && (
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => scrollPopularCarousel(-1)}
                        aria-label="Scroll popular plugins left"
                        title="Previous popular plugins"
                        className="flex h-9 w-9 items-center justify-center rounded-full border border-[#e5e5e5] bg-white text-neutral-600 transition-colors hover:bg-neutral-50 hover:text-black active:scale-95"
                      >
                        <ChevronLeft />
                      </button>
                      <button
                        type="button"
                        onClick={() => scrollPopularCarousel(1)}
                        aria-label="Scroll popular plugins right"
                        title="Next popular plugins"
                        className="flex h-9 w-9 items-center justify-center rounded-full border border-[#e5e5e5] bg-white text-neutral-600 transition-colors hover:bg-neutral-50 hover:text-black active:scale-95"
                      >
                        <ChevronRight />
                      </button>
                    </div>
                  )}
                </div>
                {popularPlugins.length > 0 ? (
                  <div ref={popularCarouselRef} aria-label="Popular plugins" className="flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-smooth pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                    {popularPlugins.map((plugin) => (
                      <div key={plugin.id} className="plugins-carousel-card w-[min(86vw,390px)] shrink-0 snap-start">
                        <PluginRow
                          plugin={plugin}
                          added={addedPlugins.includes(plugin.id)}
                          pending={installedPluginsLoading || pendingPluginActions.includes(plugin.id)}
                          onOpen={() => openPlugin(plugin)}
                          onToggle={() => togglePlugin(plugin)}
                        />
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="py-2 text-[12px] text-neutral-400">Popular rankings will appear when platform-wide installation data is available.</p>
                )}
              </section>
              <div className="mt-5">
                <button
                  type="button"
                  onClick={openAllPlugins}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[11px] font-medium text-neutral-600 transition-colors hover:bg-white hover:text-black"
                >
                  Browse all plugins
                  <ChevronRight />
                </button>
              </div>
              <div className="mt-9 space-y-7">{categories.map((category) => { const items = homePlugins.filter((plugin) => getDirectoryCategory(plugin) === category); if (normalizedHomeSearch && !items.length) return null; return <section key={category}><div className="plugins-category-heading mb-2 flex items-center gap-1 px-1"><h2 className="min-w-0 text-[18px] font-semibold tracking-[-0.025em]">{category}</h2><button type="button" onClick={() => openCategory(category)} aria-label={`View all ${category} apps and plugins`} title={`View all ${category}`} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-neutral-500 transition-all hover:bg-white hover:text-black hover:shadow-sm active:scale-95"><ChevronRight/></button><span className="ml-1 text-[10px] text-neutral-400">{items.length ? `${items.length} loaded` : "Browse all"}</span></div>{items.length ? <div className="plugins-plugin-grid grid grid-cols-1 gap-3 lg:grid-cols-2">{items.slice(0,4).map((plugin) => <PluginRow key={plugin.id} plugin={plugin} added={addedPlugins.includes(plugin.id)} pending={installedPluginsLoading || pendingPluginActions.includes(plugin.id)} onOpen={() => openPlugin(plugin)} onToggle={() => togglePlugin(plugin)}/>)}</div> : <button type="button" onClick={() => openCategory(category)} className="w-full rounded-[16px] border border-dashed border-[#dedede] bg-white/60 px-4 py-4 text-left text-[11px] text-neutral-500 transition-colors hover:bg-white">Open this category to browse its full catalogue <span aria-hidden="true">→</span></button>}</section>; })}</div>
              {homePlugins.length === 0 && <div className="mt-8 flex min-h-[140px] flex-col items-center justify-center rounded-[20px] border border-dashed border-[#d4d4d4] bg-white/70 px-6 text-center"><SearchIcon/><h2 className="mt-3 text-[13px] font-semibold">No plugins found</h2><p className="mt-1 text-[11px] text-neutral-500">Try another search.</p></div>}

            </>}
            {!showInstalledPlugins && !showConnectedPlugins && !selectedCategory && !normalizedHomeSearch && directoryError && <p className="mt-6 rounded-[14px] border border-[#e8e8e8] bg-white px-4 py-3 text-[11px] leading-5 text-neutral-500">Live marketplace is not connected yet. Showing the starter catalogue. Backend endpoint: /api/plugins/catalog.</p>}
            {!normalizedHomeSearch && (!selectedCategory || !normalizedCategorySearch) && notice && <div role="status" className="mt-6 flex items-start justify-between gap-3 rounded-[14px] border border-black/[0.07] bg-white px-4 py-3 text-[11px] leading-5 text-neutral-600"><span>{notice}</span><button type="button" aria-label="Dismiss notification" onClick={() => setNotice("")} className="shrink-0 rounded-full p-1 text-neutral-400 hover:bg-black/[0.05]"><CloseIcon/></button></div>}
            </>}
          </div>
        </div>
      )}

      {/* Custom integration forms */}
      {!selectedPlugin && customEditor && <div className="plugin-dialog-overlay absolute inset-0 z-50 flex items-center justify-center bg-black/20 p-5" onMouseDown={(event) => { if (event.target === event.currentTarget) setCustomEditor(null); }}>{customEditor === "mcp" ? <section role="dialog" aria-modal="true" aria-labelledby="custom-mcp-title" className="plugin-dialog-panel w-full max-w-[430px] rounded-[22px] border border-black/[0.07] bg-white p-6 shadow-[0_20px_60px_rgba(0,0,0,0.15)]"><div className="flex items-center justify-between gap-3"><div><h2 id="custom-mcp-title" className="text-[16px] font-semibold">Custom MCP Server</h2><p className="mt-1 text-[11px] text-neutral-500">Register a server endpoint in your directory.</p></div><button type="button" aria-label="Close MCP server form" onClick={() => setCustomEditor(null)} className="flex h-8 w-8 items-center justify-center rounded-full text-neutral-500 hover:bg-black/[0.05]"><CloseIcon/></button></div><form onSubmit={saveMcpServer} className="mt-5 space-y-4"><label className="block"><span className="mb-2 block text-[11px] font-medium text-neutral-600">Server name</span><input required value={mcpName} onChange={(event) => setMcpName(event.target.value)} placeholder="My MCP server" className="h-11 w-full rounded-[12px] border border-[#e5e5e5] bg-white px-3 text-[12px] outline-none focus:border-black/30"/></label><label className="block"><span className="mb-2 block text-[11px] font-medium text-neutral-600">Server endpoint URL</span><input required type="url" value={mcpEndpoint} onChange={(event) => setMcpEndpoint(event.target.value)} placeholder="https://example.com/mcp" className="h-11 w-full rounded-[12px] border border-[#e5e5e5] bg-white px-3 text-[12px] outline-none focus:border-black/30"/></label><label className="block"><span className="mb-2 block text-[11px] font-medium text-neutral-600">Transport</span><select value={mcpTransport} onChange={(event) => setMcpTransport(event.target.value as Transport)} className="h-11 w-full rounded-[12px] border border-[#e5e5e5] bg-white px-3 text-[12px] outline-none focus:border-black/30"><option value="streamable-http">Streamable HTTP</option><option value="sse">Server-Sent Events (SSE)</option></select></label><p className="text-[10px] leading-5 text-neutral-400">This saves the server configuration in this browser. Secure authentication, server discovery and tool execution must be completed by the ThinkClerk backend before the server can run.</p><div className="flex justify-end gap-2 pt-1"><button type="button" onClick={() => setCustomEditor(null)} className="h-10 rounded-full px-4 text-[11px] font-medium text-neutral-600 hover:bg-neutral-100">Cancel</button><button type="submit" className="h-10 rounded-full bg-black px-5 text-[11px] font-medium text-white hover:bg-neutral-800">Save server</button></div></form></section> : <section role="dialog" aria-modal="true" aria-labelledby="create-custom-plugin-title" className="plugin-dialog-panel w-full max-w-[430px] rounded-[22px] border border-black/[0.07] bg-white p-6 shadow-[0_20px_60px_rgba(0,0,0,0.15)]"><div className="flex items-center justify-between gap-3"><div><h2 id="create-custom-plugin-title" className="text-[16px] font-semibold">Create Custom Plugin</h2><p className="mt-1 text-[11px] text-neutral-500">Add a custom integration to your directory.</p></div><button type="button" aria-label="Close custom plugin form" onClick={() => setCustomEditor(null)} className="flex h-8 w-8 items-center justify-center rounded-full text-neutral-500 hover:bg-black/[0.05]"><CloseIcon/></button></div><form onSubmit={saveCustomPlugin} className="mt-5 space-y-3"><label className="block"><span className="mb-2 block text-[11px] font-medium text-neutral-600">Plugin name</span><input required value={customPluginName} onChange={(event) => setCustomPluginName(event.target.value)} placeholder="Plugin name" className="h-10 w-full rounded-[12px] border border-[#e5e5e5] bg-white px-3 text-[12px] outline-none focus:border-black/30"/></label><label className="block"><span className="mb-2 block text-[11px] font-medium text-neutral-600">Description</span><textarea value={customPluginDescription} onChange={(event) => setCustomPluginDescription(event.target.value)} placeholder="What does this plugin do?" rows={2} className="w-full resize-none rounded-[12px] border border-[#e5e5e5] bg-white px-3 py-2.5 text-[12px] outline-none focus:border-black/30"/></label><label className="block"><span className="mb-2 block text-[11px] font-medium text-neutral-600">Category</span><select value={customPluginCategory} onChange={(event) => setCustomPluginCategory(event.target.value as DirectoryCategory)} className="h-10 w-full rounded-[12px] border border-[#e5e5e5] bg-white px-3 text-[12px] outline-none focus:border-black/30">{categories.map((category) => <option key={category} value={category}>{category}</option>)}</select></label><label className="block"><span className="mb-2 block text-[11px] font-medium text-neutral-600">Official website URL (optional)</span><input type="url" value={customPluginWebsite} onChange={(event) => setCustomPluginWebsite(event.target.value)} placeholder="https://example.com" className="h-10 w-full rounded-[12px] border border-[#e5e5e5] bg-white px-3 text-[12px] outline-none focus:border-black/30"/></label><label className="block"><span className="mb-2 block text-[11px] font-medium text-neutral-600">Logo image URL (optional)</span><input type="url" value={customPluginLogo} onChange={(event) => setCustomPluginLogo(event.target.value)} placeholder="https://example.com/logo.svg" className="h-10 w-full rounded-[12px] border border-[#e5e5e5] bg-white px-3 text-[12px] outline-none focus:border-black/30"/></label><div className="flex justify-end gap-2 pt-1"><button type="button" onClick={() => setCustomEditor(null)} className="h-10 rounded-full px-4 text-[11px] font-medium text-neutral-600 hover:bg-neutral-100">Cancel</button><button type="submit" className="h-10 rounded-full bg-black px-5 text-[11px] font-medium text-white hover:bg-neutral-800">Create plugin</button></div></form></section>}</div>}
    </main>
  );
}