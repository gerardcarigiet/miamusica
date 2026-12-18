export type VisualizerPreset =
  | 'auto'
  | 'tunnel'
  | 'particles'
  | 'synthwave'
  | 'rock_flames'
  | 'hiphop_bounce'
  | 'disco_lasers'
  | 'ambient_nebula'
  | 'acoustic_aurora';

export function getPresetForGenre(genre?: string): VisualizerPreset {
  if (!genre) return 'tunnel';
  const g = genre.toLowerCase().trim();

  if (/(rock|metal|punk|industrial|grunge|heavy)/.test(g)) return 'rock_flames';
  if (/(hip-hop|hip hop|rap|trap|reggaeton|urban|r&b)/.test(g)) return 'hiphop_bounce';
  if (/(pop|dance|disco|club|house|edm|techno|eurodance|trance)/.test(g)) return 'disco_lasers';
  if (/(synthwave|retrowave|cyberpunk|electro|80s|synth)/.test(g)) return 'synthwave';
  if (/(jazz|blues|ambient|chill|lounge|lo-fi|lofi|downtempo|relax)/.test(g)) return 'ambient_nebula';
  if (/(classic|klassik|acoustic|piano|violin|folk|country|instrumental)/.test(g)) return 'acoustic_aurora';

  return 'tunnel';
}

export function getPresetLabel(p: VisualizerPreset): string {
  switch (p) {
    case 'auto': return '✨ Auto-Genre';
    case 'tunnel': return '🌀 Cyber-Tunnel';
    case 'particles': return '✨ Supernova';
    case 'synthwave': return '🌅 Synthwave';
    case 'rock_flames': return '🔥 Magma & Feuer';
    case 'hiphop_bounce': return '🎧 Hip-Hop Bounce';
    case 'disco_lasers': return '🪩 Laser-Party';
    case 'ambient_nebula': return '🌌 Nebel-Welle';
    case 'acoustic_aurora': return '🌌 Nordlicht';
  }
}
