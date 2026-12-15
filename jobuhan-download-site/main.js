document.documentElement.classList.add("js-enabled");

async function updateReleaseMetadata() {
  try {
    const response = await fetch("./release.json", { cache: "no-store" });
    if (!response.ok) return;

    const release = await response.json();
    if (
      typeof release.version !== "string" ||
      !/^v\d+\.\d+\.\d+$/.test(release.version) ||
      typeof release.publishedAt !== "string"
    ) return;

    const publishedAt = new Date(release.publishedAt);
    if (Number.isNaN(publishedAt.getTime())) return;

    document.querySelectorAll("[data-release-version]").forEach((element) => {
      element.textContent = release.version;
    });

    const publishedDate = new Intl.DateTimeFormat("ja-JP", {
      timeZone: "Asia/Tokyo",
      year: "numeric",
      month: "long",
      day: "numeric",
    }).format(publishedAt);

    document.querySelectorAll("[data-release-date]").forEach((element) => {
      element.textContent = `${publishedDate}公開`;
      if (element instanceof HTMLTimeElement) element.dateTime = release.publishedAt;
    });
  } catch {
    // Keep the version and date included in the HTML when metadata is unavailable.
  }
}

void updateReleaseMetadata();

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const revealItems = document.querySelectorAll(".reveal");

if (!reducedMotion && "IntersectionObserver" in window) {
  const observer = new IntersectionObserver((entries, currentObserver) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add("is-visible");
        currentObserver.unobserve(entry.target);
      }
    });
  }, { threshold: 0.16, rootMargin: "0px 0px -35px 0px" });

  revealItems.forEach((item) => observer.observe(item));
} else {
  revealItems.forEach((item) => item.classList.add("is-visible"));
}

const menuButton = document.querySelector(".nav-toggle");
const navigation = document.querySelector(".header-nav");

function closeMenu() {
  if (!menuButton || !navigation) return;
  menuButton.setAttribute("aria-expanded", "false");
  menuButton.setAttribute("aria-label", "メニューを開く");
  navigation.classList.remove("is-open");
}

menuButton?.addEventListener("click", () => {
  const isOpen = menuButton.getAttribute("aria-expanded") === "true";
  menuButton.setAttribute("aria-expanded", String(!isOpen));
  menuButton.setAttribute("aria-label", isOpen ? "メニューを開く" : "メニューを閉じる");
  navigation?.classList.toggle("is-open", !isOpen);
});

navigation?.querySelectorAll("a").forEach((link) => link.addEventListener("click", closeMenu));
window.addEventListener("resize", () => {
  if (window.innerWidth > 900) closeMenu();
});

const faqDialog = document.querySelector(".faq-dialog");
document.querySelectorAll("[data-open-faq]").forEach((button) => {
  button.addEventListener("click", () => {
    closeMenu();
    if (faqDialog instanceof HTMLDialogElement && !faqDialog.open) faqDialog.showModal();
  });
});

document.querySelectorAll("[data-close-faq]").forEach((button) => {
  button.addEventListener("click", () => {
    if (faqDialog instanceof HTMLDialogElement) faqDialog.close();
  });
});

faqDialog?.addEventListener("click", (event) => {
  if (event.target === faqDialog && faqDialog instanceof HTMLDialogElement) faqDialog.close();
});

