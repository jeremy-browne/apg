export const SITE_SETTINGS = {
  title: "Aussie Pilot Guide",
  description:
    "The Australian flight training blog we wish we'd had as a student pilot. Honest takes on theory, lessons, exams, and life learning to fly.",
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
  { name: "Start here", url: "/#training" },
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
