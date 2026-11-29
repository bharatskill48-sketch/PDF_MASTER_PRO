
export async function openProtectedPDF(pdfjsLib, file, password) {
  if (!file) {
    throw new Error("Please select a PDF file.");
  }

  const data = new Uint8Array(await file.arrayBuffer());

  try {
    return await pdfjsLib.getDocument({
      data,
      password: password || undefined,
      useSystemFonts: true
    }).promise;

  } catch (error) {
    if (error.name === "PasswordException") {
      throw new Error("Incorrect password or password required.");
    }

    throw error;
  }
}
