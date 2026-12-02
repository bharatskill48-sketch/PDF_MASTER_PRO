export function isValidFile(file) {
    const validTypes = ['application/pdf', 'application/acad', 'image/vnd.dwg'];
    const validExtensions = ['.pdf', '.dwg', '.dxf'];
    
    if (validTypes.includes(file.type)) return true;
    
    const fileName = file.name.toLowerCase();
    return validExtensions.some(ext => fileName.endsWith(ext));
}

export function getFileType(file) {
    if (file.name.toLowerCase().endsWith('.pdf')) return 'pdf';
    if (file.name.toLowerCase().endsWith('.dwg') || file.name.toLowerCase().endsWith('.dxf')) return 'cad';
    return 'unknown';
}
