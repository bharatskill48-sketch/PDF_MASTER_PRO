
export function createNavigation(pdfProvider, renderPage) {
  let currentPage = 1;

  function getPDF() {
    return pdfProvider();
  }

  function getTotalPages() {
    return getPDF()?.numPages || 0;
  }

  async function goToPage(pageNumber) {
    const total = getTotalPages();

    if (!total) {
      throw new Error("Please open a PDF first.");
    }

    currentPage = Math.max(
      1,
      Math.min(total, Math.floor(Number(pageNumber) || 1))
    );

    await renderPage(currentPage);

    return currentPage;
  }

  return {
    next() {
      return goToPage(currentPage + 1);
    },

    previous() {
      return goToPage(currentPage - 1);
    },

    first() {
      return goToPage(1);
    },

    last() {
      return goToPage(getTotalPages());
    },

    goToPage,

    getCurrentPage() {
      return currentPage;
    },

    getTotalPages
  };
}
