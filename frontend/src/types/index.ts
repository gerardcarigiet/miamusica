export interface User {
  id: number;
  username: string;
  role: 'admin' | 'family';
  family_id?: number;
  data_saver?: boolean;
}

export interface Track {
  id: number;
  title: string;
  artist: string;
  album: string;
  genre?: string;
  duration: number;
  file_path: string;
  cover_path?: string | null;
  file_format: string;
  lyrics?: string | null;
  youtube_url?: string | null;
  uploader_id?: number | null;
  play_count?: number;
  bpm?: number | null;
  musical_key?: string | null;
  camelot_key?: string | null;
  energy?: number | null;
  danceability?: number | null;
  valence?: number | null;
  mood_label?: string | null;
  loudness_lufs?: number | null;
  replay_gain_db?: number | null;
  waveform_json?: string | null;
  release_year?: number | null;
  exclude_from_shuffle?: boolean;
  tags?: string | null;
  track_number?: number | null;
  disc_number?: number | null;
  album_artist?: string | null;
  intro_start_sec?: number | null;
  outro_start_sec?: number | null;
  created_at: string;
}
