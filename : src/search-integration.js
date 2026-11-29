
import { searchPDF } from "./search.js";

export function setupSearch(pdfProvider, onPageFound) {
  const searchInput = document.getElementById("searchInput");
  const searchButton = document.getElementById("searchBtn");

  if (!searchInput || !searchButton) {
    console.error("Search controls not found.");
    return;
  }

  let results = [];
  let currentIndex = 0;

  async function runSearch() {
    const pdfDoc = pdfProvider();
    const query = searchInput.value.trim();

    if (!pdfDoc) {
      alert("Please open a PDF first.");
      return;
    }

    if (!query) {
      alert("Enter text to search.");
      return;
    }

    searchButton.disabled = true;
    searchButton.textContent = "Searching...";

    try {
      results = await searchPDF(pdfDoc, query);
      currentIndex = 0;

      if (!results.length) {
        alert("No matching text found.");
        return;
      }

      showResult();
    } catch (error) {
      console.error(error);
      alert("Search failed.");
    } finally {
      searchButton.disabled = false;
      searchButton.textContent = "Search";
    }
  }

  function showResult() {
    const result = results[currentIndex];

    onPageFound(result.page, result);

    const status = document.getElementById("pageStatus");

    if (status) {
      status.textContent =
        `Page ${result.page} | Match ${currentIndex + 1}/${results.length}`;
    }
  }

  searchButton.addEventListener("click", runSearch);

  searchInput.addEventListener("keydown", event => {
    if (event.key === "Enter") {
      runSearch();
    }
  });

  return {
    next() {
      if (!results.length) return;
      currentIndex = (currentIndex + 1) % results.length;
      showResult();
    },

    previous() {
      if (!results.length) return;
      currentIndex =
        (currentIndex - 1 + results.length) % results.length;
      showResult();
    }
  };
}
