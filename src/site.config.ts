export const SITE_SETTINGS = {
  title: "Aussie Pilot Guide",
  description:
    "Australian flight training guides for aspiring pilots and RPL, PPL and CPL students, covering licence pathways, practical flying and flight planning.",
  owner: "APG",
  ogImages: "",
  socials: [
    {
      icon: "instagram",
      label: "Instagram",
      url: "https://www.instagram.com/aussiepilotguide/",
      handle: "@aussiepilotguide",
    },
  ] as { icon: string; label: string; url: string; handle: string }[],
};

export const header = [
  { name: "Find a DAME", url: "/find-a-dame" },
  { name: "Training topics", url: "/#training" },
  {
    name: "Flight guides",
    url: "/blog",
  },
  {
    name: "About",
    url: "/about",
  },
];

export const footer = [
  {
    title: "Content",
    links: [
      { name: "Find a DAME", url: "/find-a-dame" },
      {
        name: "Flight guides",
        url: "/blog",
      },
      {
        name: "About",
        url: "/about",
      },
      {
        name: "Authors",
        url: "/authors",
      },
      {
        name: "Search",
        url: "/search",
      },
    ],
  },
  {
    title: "More",
    links: [
      {
        name: "RSS",
        url: "/rss.xml",
      },
      {
        name: "Sitemap",
        url: "/sitemap.xml",
      },
      {
        name: "LLMs",
        url: "/llms.txt",
      },
            {
        name: "Contact",
        url: "/contact",
      },
    ],
  },
];
