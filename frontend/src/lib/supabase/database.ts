export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          email: string;
          name: string;
          avatar_url: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          email: string;
          name: string;
          avatar_url?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          email?: string;
          name?: string;
          avatar_url?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      videos: {
        Row: {
          id: string;
          user_id: string;
          filename: string;
          storage_url: string | null;
          status: string;
          duration: string | number | null;
          width: number | null;
          height: number | null;
          fps: string | number | null;
          has_audio: boolean | null;
          processed_at: string | null;
          processing_error: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          filename: string;
          storage_url?: string | null;
          status: string;
          duration?: string | number | null;
          width?: number | null;
          height?: number | null;
          fps?: string | number | null;
          has_audio?: boolean | null;
          processed_at?: string | null;
          processing_error?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          filename?: string;
          storage_url?: string | null;
          status?: string;
          duration?: string | number | null;
          width?: number | null;
          height?: number | null;
          fps?: string | number | null;
          has_audio?: boolean | null;
          processed_at?: string | null;
          processing_error?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      video_analysis: {
        Row: {
          id: string;
          video_id: string;
          transcript: string | null;
          summary: string | null;
          topic: string | null;
          audience: string | null;
          tone: string | null;
          key_topics: Json | null;
          key_moments: Json | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          video_id: string;
          transcript?: string | null;
          summary?: string | null;
          topic?: string | null;
          audience?: string | null;
          tone?: string | null;
          key_topics?: Json | null;
          key_moments?: Json | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          video_id?: string;
          transcript?: string | null;
          summary?: string | null;
          topic?: string | null;
          audience?: string | null;
          tone?: string | null;
          key_topics?: Json | null;
          key_moments?: Json | null;
          created_at?: string;
        };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}