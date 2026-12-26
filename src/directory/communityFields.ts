export const services = [
  "Class 1 initial",
  "Class 1 renewal",
  "Class 2 initial",
  "Class 2 renewal",
  "Class 3 initial",
  "Class 3 renewal",
  "Eye examination",
  "Additional test",
  "Other service",
] as const;

export const contributions = {
  review: "Review your visit",
  price: "Share a price",
  claim: "Verify your practice",
  sponsor: "Enquire about sponsorship",
  report: "Report incorrect information",
  remove: "Remove my review",
};
export type Kind = keyof typeof contributions;

export const endpoints: Record<Kind, string> = {
  review: "reviews",
  price: "prices",
  claim: "practice-claims",
  sponsor: "sponsorships",
  report: "directory-report",
  remove: "directory-remove",
};

export function checkMonth(value: string, now = new Date()) {
  return (
    /^\d{4}-(0[1-9]|1[0-2])$/.test(value) &&
    value >= "1900-01" &&
    value <= now.toISOString().slice(0, 7)
  );
}

export function parseSubmission(form: FormData, kind: Kind) {
  const field = (key: string, max: number, required = true) => {
    const value = form.get(key);
    if (typeof value !== "string" && required)
      throw new Error("Complete all required fields.");
    const text = typeof value === "string" ? value.trim() : "";
    if (
      (required && !text) ||
      text.length > max ||
      /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text)
    )
      throw new Error("Please check the " + key + " field.");
    return text;
  };
  const email = field("email", 254).toLowerCase();
  const practiceId = field("practiceId", 180);
  if (
    !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email) ||
    field("consent", 3) !== "yes"
  )
    throw new Error("Check your email and consent.");
  const data: Record<string, string | number> = {};
  if (kind === "review" || kind === "price") {
    const month = field("month", 7);
    if (!checkMonth(month))
      throw new Error("Choose a valid visit or price month.");
    if (kind === "review") {
      for (const key of ["booking", "wait", "accessibility"]) {
        const v = field(key, 1);
        if (!/^[1-5]$/.test(v))
          throw new Error("Rate each category from 1 to 5.");
        data[key] = Number(v);
      }
      Object.assign(data, {
        month,
        display: field("display", 50, false),
        comment: field("comment", 750, false),
      });
    } else {
      const amount = field("amount", 10);
      const currency = field("currency", 3).toUpperCase();
      const service = field("service", 50);
      const source = field("source", 8);
      const inclusions = field("inclusions", 180, false);
      if (
        !/^\d{1,7}(\.\d{1,2})?$/.test(amount) ||
        !Intl.supportedValuesOf("currency").includes(currency) ||
        !(services as readonly string[]).includes(service) ||
        !["pilot", "practice"].includes(source) ||
        (["Additional test", "Other service"].includes(service) && !inclusions)
      ) {
        throw new Error(
          "Check the fee, currency and service. Describe additional tests or other services.",
        );
      }
      Object.assign(data, {
        date: month,
        amount: Number(amount),
        currency,
        service,
        source,
        inclusions,
      });
    }
  } else if (kind !== "remove") {
    if (kind !== "report")
      Object.assign(data, {
        name: field("name", 100),
        role: field("role", 100),
      });
    data.message = field("message", 750);
  }
  return { email, practiceId, data };
}
