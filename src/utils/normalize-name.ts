// mayúsculas, tildes y espacios
export const normalizeText = (text: string): string =>
    text
        .normalize('NFD')// Separa cada letra de su tilde (ó pasa a ser o + tilde)
        .replace(/\p{Diacritic}/gu, '') // Borra esas tildes sueltas. g es "todas" y u habilita \p{...}
        .toLowerCase() // Pasa a minusculas
        .trim() // Saca espacios del principio y del final
        .replace(/\s+/g, ' ');// Deja un solo espacio entre palabras.


export const normalizeName = (name: string): string =>
    normalizeText(name)
        .split(' ') // Corta en palabras, aunque haya varios espacios
        .map((word) => word.replace(/s$/, '').replace(/e$/, '')) // A cada palabra le saca la s final y después la e final
        .join(' '); // Une las palabras con un solo espacio