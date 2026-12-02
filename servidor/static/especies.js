// Aves del modelo y su nivel en el comedero. masa, b (envergadura) y f son valores
// didacticos ajustables; el orden coincide con el nivel que abre cada una.
export const ESPECIES = [
  {
    id: 'rusty', nombre: 'Rusty Blackbird', cientifico: 'Euphagus carolinus', alimento: 'Semillas grandes',
    masa: 60, b: 360, f: 13, amp: 120,
    ficha: 'Ave de humedales boscosos de Norteamérica, que se reproduce en el bosque boreal. La UICN la clasifica como Vulnerable y es una de las especies con declive más rápido del continente [3]. Masa y frecuencia son valores didácticos.',
    modelo: {
      dorso: 0x2b2a28, vientre: 0x4a3a2a, cabeza: 0x332b24, ala: 0x24231f, cola: { largo: 1.5, ancho: 0.2, color: 0x1f1e1b },
      pico: { largo: 0.62, radio: 0.11, color: 0x14130f }, iris: 0xe8dc8a,
    },
  },
  {
    id: 'evening', nombre: 'Evening Grosbeak', cientifico: 'Coccothraustes vespertinus', alimento: 'Mezcla media',
    masa: 60, b: 330, f: 14, amp: 120,
    ficha: 'Pinzón robusto de pico cónico grande. La UICN lo clasifica como Vulnerable por descensos en su área de distribución durante unos 40 años [4]. Su envergadura ronda los 30 a 36 cm; masa y frecuencia son valores didácticos.',
    modelo: {
      dorso: 0xb98a1f, vientre: 0xe0b52e, cabeza: 0x5c4a2a, ala: 0x1b1a18, parche: 0xf2efe6, ceja: 0xf0c52e, cola: { largo: 0.85, ancho: 0.22, color: 0x1b1a18 },
      pico: { largo: 0.72, radio: 0.3, color: 0xcfd6a0 }, iris: 0x14130f,
    },
  },
  {
    id: 'woodpecker', nombre: 'Red-cockaded Woodpecker', cientifico: 'Dryobates borealis', alimento: 'Alpiste',
    masa: 47, b: 350, f: 15, amp: 125,
    ficha: 'Carpintero del sureste de Estados Unidos. En 2024 pasó de En Peligro a Amenazado bajo la Ley de Especies en Peligro de ese país [5]. Masa, envergadura y frecuencia son valores didácticos.',
    modelo: {
      dorso: 0x25241f, vientre: 0xe9e4d6, cabeza: 0x14130f, ala: 0x25241f, barras: 0xece5d7, mejilla: 0xf2efe6, cocarda: 0xd4352b, cola: { largo: 1.25, ancho: 0.16, color: 0x25241f },
      pico: { largo: 0.95, radio: 0.09, color: 0x3a3a38 }, iris: 0x14130f,
    },
  },
];
