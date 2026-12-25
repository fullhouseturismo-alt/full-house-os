export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      ad_accounts: {
        Row: {
          connected_at: string | null
          created_at: string
          currency: string
          external_id: string
          id: string
          last_error: string | null
          last_synced_at: string | null
          name: string | null
          org_id: string
          platform: Database["public"]["Enums"]["ad_platform"]
          property_id: string | null
          status: string
          timezone: string
          token_secret_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          connected_at?: string | null
          created_at?: string
          currency?: string
          external_id: string
          id?: string
          last_error?: string | null
          last_synced_at?: string | null
          name?: string | null
          org_id: string
          platform: Database["public"]["Enums"]["ad_platform"]
          property_id?: string | null
          status?: string
          timezone?: string
          token_secret_id?: string | null
          updated_at?: string
        }
        Update: {
          connected_at?: string | null
          created_at?: string
          currency?: string
          external_id?: string
          id?: string
          last_error?: string | null
          last_synced_at?: string | null
          name?: string | null
          org_id?: string
          platform?: Database["public"]["Enums"]["ad_platform"]
          property_id?: string | null
          status?: string
          timezone?: string
          token_secret_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ad_accounts_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ad_accounts_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      ad_campaigns: {
        Row: {
          ad_account_id: string
          created_at: string
          external_id: string
          id: string
          name: string
          objective: string | null
          org_id: string
          platform: Database["public"]["Enums"]["ad_platform"]
          status: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          ad_account_id: string
          created_at?: string
          external_id: string
          id?: string
          name: string
          objective?: string | null
          org_id: string
          platform: Database["public"]["Enums"]["ad_platform"]
          status?: string | null
          updated_at?: string
        }
        Update: {
          ad_account_id?: string
          created_at?: string
          external_id?: string
          id?: string
          name?: string
          objective?: string | null
          org_id?: string
          platform?: Database["public"]["Enums"]["ad_platform"]
          status?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ad_campaigns_ad_account_id_fkey"
            columns: ["ad_account_id"]
            isOneToOne: false
            referencedRelation: "ad_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ad_campaigns_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      ad_insights_daily: {
        Row: {
          ad_account_id: string
          clicks: number
          conversations_started: number
          created_at: string
          date: string
          external_id: string
          frequency: number
          impressions: number
          level: string
          org_id: string
          outbound_clicks: number
          platform: Database["public"]["Enums"]["ad_platform"]
          platform_conversion_value_cents: number
          platform_conversions: number
          raw: Json | null
          reach: number
          spend_cents: number
          updated_at: string
          video_3s_views: number
          video_thruplays: number
        }
        ComputedFields: never
        Insert: {
          ad_account_id: string
          clicks?: number
          conversations_started?: number
          created_at?: string
          date: string
          external_id: string
          frequency?: number
          impressions?: number
          level: string
          org_id: string
          outbound_clicks?: number
          platform: Database["public"]["Enums"]["ad_platform"]
          platform_conversion_value_cents?: number
          platform_conversions?: number
          raw?: Json | null
          reach?: number
          spend_cents?: number
          updated_at?: string
          video_3s_views?: number
          video_thruplays?: number
        }
        Update: {
          ad_account_id?: string
          clicks?: number
          conversations_started?: number
          created_at?: string
          date?: string
          external_id?: string
          frequency?: number
          impressions?: number
          level?: string
          org_id?: string
          outbound_clicks?: number
          platform?: Database["public"]["Enums"]["ad_platform"]
          platform_conversion_value_cents?: number
          platform_conversions?: number
          raw?: Json | null
          reach?: number
          spend_cents?: number
          updated_at?: string
          video_3s_views?: number
          video_thruplays?: number
        }
        Relationships: [
          {
            foreignKeyName: "ad_insights_daily_ad_account_id_fkey"
            columns: ["ad_account_id"]
            isOneToOne: false
            referencedRelation: "ad_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ad_insights_daily_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      ad_publications: {
        Row: {
          ad_code: string
          ad_name: string
          ad_set_id: string
          approved_at: string | null
          approved_by: string | null
          approved_by_email: string | null
          body: string
          claimed_at: string | null
          created_at: string
          created_by: string | null
          created_by_email: string | null
          creative_id: string
          error: string | null
          external_ad_id: string | null
          external_creative_id: string | null
          external_media_id: string | null
          headline: string
          id: string
          org_id: string
          property_id: string
          simulated: boolean
          status: string
          updated_at: string
          wa_message: string
        }
        ComputedFields: never
        Insert: {
          ad_code: string
          ad_name: string
          ad_set_id: string
          approved_at?: string | null
          approved_by?: string | null
          approved_by_email?: string | null
          body: string
          claimed_at?: string | null
          created_at?: string
          created_by?: string | null
          created_by_email?: string | null
          creative_id: string
          error?: string | null
          external_ad_id?: string | null
          external_creative_id?: string | null
          external_media_id?: string | null
          headline: string
          id?: string
          org_id: string
          property_id: string
          simulated?: boolean
          status?: string
          updated_at?: string
          wa_message: string
        }
        Update: {
          ad_code?: string
          ad_name?: string
          ad_set_id?: string
          approved_at?: string | null
          approved_by?: string | null
          approved_by_email?: string | null
          body?: string
          claimed_at?: string | null
          created_at?: string
          created_by?: string | null
          created_by_email?: string | null
          creative_id?: string
          error?: string | null
          external_ad_id?: string | null
          external_creative_id?: string | null
          external_media_id?: string | null
          headline?: string
          id?: string
          org_id?: string
          property_id?: string
          simulated?: boolean
          status?: string
          updated_at?: string
          wa_message?: string
        }
        Relationships: [
          {
            foreignKeyName: "ad_publications_ad_set_id_fkey"
            columns: ["ad_set_id"]
            isOneToOne: false
            referencedRelation: "ad_sets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ad_publications_creative_id_fkey"
            columns: ["creative_id"]
            isOneToOne: false
            referencedRelation: "creatives"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ad_publications_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ad_publications_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      ad_reach_periods: {
        Row: {
          ad_account_id: string
          created_at: string
          days: number
          external_id: string
          impressions: number
          level: string
          org_id: string
          platform: Database["public"]["Enums"]["ad_platform"]
          reach: number
          until: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          ad_account_id: string
          created_at?: string
          days: number
          external_id: string
          impressions?: number
          level: string
          org_id: string
          platform: Database["public"]["Enums"]["ad_platform"]
          reach?: number
          until: string
          updated_at?: string
        }
        Update: {
          ad_account_id?: string
          created_at?: string
          days?: number
          external_id?: string
          impressions?: number
          level?: string
          org_id?: string
          platform?: Database["public"]["Enums"]["ad_platform"]
          reach?: number
          until?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ad_reach_periods_ad_account_id_fkey"
            columns: ["ad_account_id"]
            isOneToOne: false
            referencedRelation: "ad_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ad_reach_periods_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      ad_sets: {
        Row: {
          campaign_id: string
          created_at: string
          daily_budget_cents: number | null
          external_id: string
          id: string
          name: string
          org_id: string
          status: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          campaign_id: string
          created_at?: string
          daily_budget_cents?: number | null
          external_id: string
          id?: string
          name: string
          org_id: string
          status?: string | null
          updated_at?: string
        }
        Update: {
          campaign_id?: string
          created_at?: string
          daily_budget_cents?: number | null
          external_id?: string
          id?: string
          name?: string
          org_id?: string
          status?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ad_sets_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "ad_campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ad_sets_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      ads: {
        Row: {
          ad_set_id: string
          created_at: string
          creative_id: string | null
          external_id: string
          id: string
          name: string
          org_id: string
          preview_url: string | null
          status: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          ad_set_id: string
          created_at?: string
          creative_id?: string | null
          external_id: string
          id?: string
          name: string
          org_id: string
          preview_url?: string | null
          status?: string | null
          updated_at?: string
        }
        Update: {
          ad_set_id?: string
          created_at?: string
          creative_id?: string | null
          external_id?: string
          id?: string
          name?: string
          org_id?: string
          preview_url?: string | null
          status?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ads_ad_set_id_fkey"
            columns: ["ad_set_id"]
            isOneToOne: false
            referencedRelation: "ad_sets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ads_creative_id_fkey"
            columns: ["creative_id"]
            isOneToOne: false
            referencedRelation: "creatives"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ads_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      agency_clients: {
        Row: {
          access_level: Database["public"]["Enums"]["agency_access_level"]
          agency_org_id: string
          client_org_id: string
          created_at: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          access_level?: Database["public"]["Enums"]["agency_access_level"]
          agency_org_id: string
          client_org_id: string
          created_at?: string
          updated_at?: string
        }
        Update: {
          access_level?: Database["public"]["Enums"]["agency_access_level"]
          agency_org_id?: string
          client_org_id?: string
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "agency_clients_agency_org_id_fkey"
            columns: ["agency_org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agency_clients_client_org_id_fkey"
            columns: ["client_org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_corrections: {
        Row: {
          conversation_id: string | null
          corrected_by: string | null
          created_at: string
          draft_text: string
          final_text: string | null
          id: string
          kind: string
          message_id: string | null
          org_id: string
          prompt_version: string | null
          property_id: string
          reason: string | null
          reviewed_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          conversation_id?: string | null
          corrected_by?: string | null
          created_at?: string
          draft_text: string
          final_text?: string | null
          id?: string
          kind?: string
          message_id?: string | null
          org_id: string
          prompt_version?: string | null
          property_id: string
          reason?: string | null
          reviewed_at?: string | null
          updated_at?: string
        }
        Update: {
          conversation_id?: string | null
          corrected_by?: string | null
          created_at?: string
          draft_text?: string
          final_text?: string | null
          id?: string
          kind?: string
          message_id?: string | null
          org_id?: string
          prompt_version?: string | null
          property_id?: string
          reason?: string | null
          reviewed_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_corrections_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_corrections_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_corrections_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_corrections_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_runs: {
        Row: {
          cache_read_tokens: number
          cache_write_tokens: number
          conversation_id: string | null
          cost_micros: number
          created_at: string
          error: string | null
          id: string
          input_tokens: number
          latency_ms: number | null
          model: string
          org_id: string
          output_tokens: number
          property_id: string | null
          purpose: string
          success: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cache_read_tokens?: number
          cache_write_tokens?: number
          conversation_id?: string | null
          cost_micros?: number
          created_at?: string
          error?: string | null
          id?: string
          input_tokens?: number
          latency_ms?: number | null
          model: string
          org_id: string
          output_tokens?: number
          property_id?: string | null
          purpose: string
          success?: boolean
          updated_at?: string
        }
        Update: {
          cache_read_tokens?: number
          cache_write_tokens?: number
          conversation_id?: string | null
          cost_micros?: number
          created_at?: string
          error?: string | null
          id?: string
          input_tokens?: number
          latency_ms?: number | null
          model?: string
          org_id?: string
          output_tokens?: number
          property_id?: string | null
          purpose?: string
          success?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_runs_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_runs_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_runs_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      alert_states: {
        Row: {
          created_at: string
          id: string
          key: string
          notified_at: string | null
          org_id: string
          property_id: string
          snoozed_until: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          key: string
          notified_at?: string | null
          org_id: string
          property_id: string
          snoozed_until?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          key?: string
          notified_at?: string | null
          org_id?: string
          property_id?: string
          snoozed_until?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "alert_states_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "alert_states_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      ari_sync_log: {
        Row: {
          at: string
          connection_id: string | null
          created_at: string
          date_from: string | null
          date_to: string | null
          duration_ms: number | null
          id: string
          items: number
          kind: string
          org_id: string
          property_id: string
          response: Json | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          at?: string
          connection_id?: string | null
          created_at?: string
          date_from?: string | null
          date_to?: string | null
          duration_ms?: number | null
          id?: string
          items?: number
          kind: string
          org_id: string
          property_id: string
          response?: Json | null
          status: string
          updated_at?: string
        }
        Update: {
          at?: string
          connection_id?: string | null
          created_at?: string
          date_from?: string | null
          date_to?: string | null
          duration_ms?: number | null
          id?: string
          items?: number
          kind?: string
          org_id?: string
          property_id?: string
          response?: Json | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ari_sync_log_connection_id_fkey"
            columns: ["connection_id"]
            isOneToOne: false
            referencedRelation: "channel_connections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ari_sync_log_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ari_sync_log_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      attributions: {
        Row: {
          ad_id: string | null
          ad_platform: Database["public"]["Enums"]["ad_platform"] | null
          adset_id: string | null
          campaign_id: string | null
          confidence: Database["public"]["Enums"]["confidence"]
          created_at: string
          id: string
          model: string
          opportunity_id: string | null
          org_id: string
          property_id: string
          reservation_id: string | null
          updated_at: string
          utm: NonNullable<Json>
          weight: number
        }
        ComputedFields: never
        Insert: {
          ad_id?: string | null
          ad_platform?: Database["public"]["Enums"]["ad_platform"] | null
          adset_id?: string | null
          campaign_id?: string | null
          confidence: Database["public"]["Enums"]["confidence"]
          created_at?: string
          id?: string
          model: string
          opportunity_id?: string | null
          org_id: string
          property_id: string
          reservation_id?: string | null
          updated_at?: string
          utm?: NonNullable<Json>
          weight?: number
        }
        Update: {
          ad_id?: string | null
          ad_platform?: Database["public"]["Enums"]["ad_platform"] | null
          adset_id?: string | null
          campaign_id?: string | null
          confidence?: Database["public"]["Enums"]["confidence"]
          created_at?: string
          id?: string
          model?: string
          opportunity_id?: string | null
          org_id?: string
          property_id?: string
          reservation_id?: string | null
          updated_at?: string
          utm?: NonNullable<Json>
          weight?: number
        }
        Relationships: [
          {
            foreignKeyName: "attributions_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attributions_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attributions_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attributions_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "reservations"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_log: {
        Row: {
          action: string
          created_at: string
          diff: NonNullable<Json>
          entity: string
          entity_id: string | null
          id: string
          org_id: string
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          created_at?: string
          diff?: NonNullable<Json>
          entity: string
          entity_id?: string | null
          id?: string
          org_id: string
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          action?: string
          created_at?: string
          diff?: NonNullable<Json>
          entity?: string
          entity_id?: string | null
          id?: string
          org_id?: string
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "audit_log_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      automation_rules: {
        Row: {
          action: string
          action_params: NonNullable<Json>
          active: boolean
          condition: NonNullable<Json>
          cooldown_hours: number
          created_at: string
          created_by: string | null
          id: string
          last_run: Json | null
          last_run_at: string | null
          live_at: string | null
          live_by_email: string | null
          mode: string
          name: string
          org_id: string
          property_id: string | null
          scope: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          action: string
          action_params?: NonNullable<Json>
          active?: boolean
          condition?: NonNullable<Json>
          cooldown_hours?: number
          created_at?: string
          created_by?: string | null
          id?: string
          last_run?: Json | null
          last_run_at?: string | null
          live_at?: string | null
          live_by_email?: string | null
          mode?: string
          name: string
          org_id: string
          property_id?: string | null
          scope?: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          action?: string
          action_params?: NonNullable<Json>
          active?: boolean
          condition?: NonNullable<Json>
          cooldown_hours?: number
          created_at?: string
          created_by?: string | null
          id?: string
          last_run?: Json | null
          last_run_at?: string | null
          live_at?: string | null
          live_by_email?: string | null
          mode?: string
          name?: string
          org_id?: string
          property_id?: string | null
          scope?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "automation_rules_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "automation_rules_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      bot_suggestions: {
        Row: {
          applied_ref: string | null
          content: string
          created_at: string
          decided_at: string | null
          decided_by: string | null
          id: string
          kind: string
          org_id: string
          property_id: string
          rationale: string | null
          source: string
          source_ref: string | null
          status: string
          title: string | null
          topic: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          applied_ref?: string | null
          content: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          id?: string
          kind: string
          org_id: string
          property_id: string
          rationale?: string | null
          source: string
          source_ref?: string | null
          status?: string
          title?: string | null
          topic?: string | null
          updated_at?: string
        }
        Update: {
          applied_ref?: string | null
          content?: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          id?: string
          kind?: string
          org_id?: string
          property_id?: string
          rationale?: string | null
          source?: string
          source_ref?: string | null
          status?: string
          title?: string | null
          topic?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "bot_suggestions_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bot_suggestions_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      bot_unknown_questions: {
        Row: {
          answered_at: string | null
          answered_by: string | null
          conversation_id: string | null
          created_at: string
          id: string
          knowledge_item_id: string | null
          last_asked_at: string
          message_id: string | null
          org_id: string
          property_id: string
          question: string
          status: string
          times_asked: number
          topic: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          answered_at?: string | null
          answered_by?: string | null
          conversation_id?: string | null
          created_at?: string
          id?: string
          knowledge_item_id?: string | null
          last_asked_at?: string
          message_id?: string | null
          org_id: string
          property_id: string
          question: string
          status?: string
          times_asked?: number
          topic?: string | null
          updated_at?: string
        }
        Update: {
          answered_at?: string | null
          answered_by?: string | null
          conversation_id?: string | null
          created_at?: string
          id?: string
          knowledge_item_id?: string | null
          last_asked_at?: string
          message_id?: string | null
          org_id?: string
          property_id?: string
          question?: string
          status?: string
          times_asked?: number
          topic?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "bot_unknown_questions_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bot_unknown_questions_knowledge_item_id_fkey"
            columns: ["knowledge_item_id"]
            isOneToOne: false
            referencedRelation: "knowledge_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bot_unknown_questions_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bot_unknown_questions_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bot_unknown_questions_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      budgets: {
        Row: {
          alert_pct: number
          created_at: string
          id: string
          kind: string
          monthly_limit_cents: number
          org_id: string
          property_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          alert_pct?: number
          created_at?: string
          id?: string
          kind: string
          monthly_limit_cents: number
          org_id: string
          property_id?: string | null
          updated_at?: string
        }
        Update: {
          alert_pct?: number
          created_at?: string
          id?: string
          kind?: string
          monthly_limit_cents?: number
          org_id?: string
          property_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "budgets_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "budgets_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      calendar_events: {
        Row: {
          created_at: string
          ends_on: string
          id: string
          is_demo: boolean
          name: string
          org_id: string
          property_id: string
          starts_on: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          ends_on: string
          id?: string
          is_demo?: boolean
          name: string
          org_id: string
          property_id: string
          starts_on: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          ends_on?: string
          id?: string
          is_demo?: boolean
          name?: string
          org_id?: string
          property_id?: string
          starts_on?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "calendar_events_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calendar_events_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      cash_movements: {
        Row: {
          amount_cents: number
          cash_session_id: string
          created_at: string
          created_by: string | null
          currency: string
          description: string | null
          id: string
          kind: string
          method: string
          org_id: string
          payment_id: string | null
          request_ref: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          cash_session_id: string
          created_at?: string
          created_by?: string | null
          currency?: string
          description?: string | null
          id?: string
          kind: string
          method: string
          org_id: string
          payment_id?: string | null
          request_ref?: string | null
          updated_at?: string
        }
        Update: {
          amount_cents?: number
          cash_session_id?: string
          created_at?: string
          created_by?: string | null
          currency?: string
          description?: string | null
          id?: string
          kind?: string
          method?: string
          org_id?: string
          payment_id?: string | null
          request_ref?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "cash_movements_cash_session_id_fkey"
            columns: ["cash_session_id"]
            isOneToOne: false
            referencedRelation: "cash_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cash_movements_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cash_movements_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
        ]
      }
      cash_sessions: {
        Row: {
          closed_at: string | null
          closed_by: string | null
          counted: NonNullable<Json>
          created_at: string
          currency: string
          difference_cents: number | null
          expected: NonNullable<Json>
          id: string
          notes: string | null
          opened_at: string
          opened_by: string | null
          opening_cents: number
          org_id: string
          property_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          closed_at?: string | null
          closed_by?: string | null
          counted?: NonNullable<Json>
          created_at?: string
          currency?: string
          difference_cents?: number | null
          expected?: NonNullable<Json>
          id?: string
          notes?: string | null
          opened_at?: string
          opened_by?: string | null
          opening_cents?: number
          org_id: string
          property_id: string
          updated_at?: string
        }
        Update: {
          closed_at?: string | null
          closed_by?: string | null
          counted?: NonNullable<Json>
          created_at?: string
          currency?: string
          difference_cents?: number | null
          expected?: NonNullable<Json>
          id?: string
          notes?: string | null
          opened_at?: string
          opened_by?: string | null
          opening_cents?: number
          org_id?: string
          property_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "cash_sessions_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cash_sessions_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      channel_adjustments: {
        Row: {
          active: boolean
          adjustment_pct: number
          channel: Database["public"]["Enums"]["booking_channel"]
          created_at: string
          id: string
          org_id: string
          property_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          adjustment_pct?: number
          channel: Database["public"]["Enums"]["booking_channel"]
          created_at?: string
          id?: string
          org_id: string
          property_id: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          adjustment_pct?: number
          channel?: Database["public"]["Enums"]["booking_channel"]
          created_at?: string
          id?: string
          org_id?: string
          property_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "channel_adjustments_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_adjustments_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      channel_commissions: {
        Row: {
          channel: Database["public"]["Enums"]["booking_channel"] | null
          created_at: string
          id: string
          org_id: string
          pct: number
          property_id: string
          updated_at: string
          valid_from: string
        }
        ComputedFields: never
        Insert: {
          channel?: Database["public"]["Enums"]["booking_channel"] | null
          created_at?: string
          id?: string
          org_id: string
          pct: number
          property_id: string
          updated_at?: string
          valid_from?: string
        }
        Update: {
          channel?: Database["public"]["Enums"]["booking_channel"] | null
          created_at?: string
          id?: string
          org_id?: string
          pct?: number
          property_id?: string
          updated_at?: string
          valid_from?: string
        }
        Relationships: [
          {
            foreignKeyName: "channel_commissions_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_commissions_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      channel_connections: {
        Row: {
          certified: boolean
          connected_at: string | null
          created_at: string
          external_property_id: string | null
          id: string
          last_error: string | null
          last_pull_at: string | null
          last_push_at: string | null
          org_id: string
          property_id: string
          provider: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          certified?: boolean
          connected_at?: string | null
          created_at?: string
          external_property_id?: string | null
          id?: string
          last_error?: string | null
          last_pull_at?: string | null
          last_push_at?: string | null
          org_id: string
          property_id: string
          provider: string
          status?: string
          updated_at?: string
        }
        Update: {
          certified?: boolean
          connected_at?: string | null
          created_at?: string
          external_property_id?: string | null
          id?: string
          last_error?: string | null
          last_pull_at?: string | null
          last_push_at?: string | null
          org_id?: string
          property_id?: string
          provider?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "channel_connections_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_connections_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      channel_mappings: {
        Row: {
          connection_id: string
          created_at: string
          external_id: string
          id: string
          local_id: string
          local_kind: string
          meta: NonNullable<Json>
          org_id: string
          property_id: string
          unit_type_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          connection_id: string
          created_at?: string
          external_id: string
          id?: string
          local_id: string
          local_kind: string
          meta?: NonNullable<Json>
          org_id: string
          property_id: string
          unit_type_id?: string | null
          updated_at?: string
        }
        Update: {
          connection_id?: string
          created_at?: string
          external_id?: string
          id?: string
          local_id?: string
          local_kind?: string
          meta?: NonNullable<Json>
          org_id?: string
          property_id?: string
          unit_type_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "channel_mappings_connection_id_fkey"
            columns: ["connection_id"]
            isOneToOne: false
            referencedRelation: "channel_connections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_mappings_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_mappings_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_mappings_unit_type_id_fkey"
            columns: ["unit_type_id"]
            isOneToOne: false
            referencedRelation: "unit_types"
            referencedColumns: ["id"]
          },
        ]
      }
      consents: {
        Row: {
          at: string
          created_at: string
          granted: boolean
          guest_id: string
          id: string
          ip: unknown
          kind: string
          org_id: string
          source: string
          text_shown: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          at?: string
          created_at?: string
          granted: boolean
          guest_id: string
          id?: string
          ip?: unknown
          kind: string
          org_id: string
          source: string
          text_shown?: string | null
          updated_at?: string
        }
        Update: {
          at?: string
          created_at?: string
          granted?: boolean
          guest_id?: string
          id?: string
          ip?: unknown
          kind?: string
          org_id?: string
          source?: string
          text_shown?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "consents_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "guests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "consents_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      contact_learning: {
        Row: {
          alpha: number
          beta: number
          channel: Database["public"]["Enums"]["contact_channel"]
          created_at: string
          id: string
          org_id: string
          property_id: string
          purpose: Database["public"]["Enums"]["contact_purpose"]
          segment: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          alpha?: number
          beta?: number
          channel: Database["public"]["Enums"]["contact_channel"]
          created_at?: string
          id?: string
          org_id: string
          property_id: string
          purpose: Database["public"]["Enums"]["contact_purpose"]
          segment: string
          updated_at?: string
        }
        Update: {
          alpha?: number
          beta?: number
          channel?: Database["public"]["Enums"]["contact_channel"]
          created_at?: string
          id?: string
          org_id?: string
          property_id?: string
          purpose?: Database["public"]["Enums"]["contact_purpose"]
          segment?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "contact_learning_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contact_learning_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      contact_log: {
        Row: {
          booking_id: string | null
          channel: Database["public"]["Enums"]["contact_channel"] | null
          cost_micros: number | null
          created_at: string
          decision: string
          dedup_key: string
          expected_value_cents: number | null
          guest_id: string
          id: string
          org_id: string
          outcome: string | null
          outcome_at: string | null
          priority: number
          property_id: string
          purpose: Database["public"]["Enums"]["contact_purpose"]
          reason: string | null
          requested_channels: Database["public"]["Enums"]["contact_channel"][]
          send_at: string | null
          source: string
          topic: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          booking_id?: string | null
          channel?: Database["public"]["Enums"]["contact_channel"] | null
          cost_micros?: number | null
          created_at?: string
          decision: string
          dedup_key: string
          expected_value_cents?: number | null
          guest_id: string
          id?: string
          org_id: string
          outcome?: string | null
          outcome_at?: string | null
          priority?: number
          property_id: string
          purpose: Database["public"]["Enums"]["contact_purpose"]
          reason?: string | null
          requested_channels?: Database["public"]["Enums"]["contact_channel"][]
          send_at?: string | null
          source: string
          topic?: string | null
          updated_at?: string
        }
        Update: {
          booking_id?: string | null
          channel?: Database["public"]["Enums"]["contact_channel"] | null
          cost_micros?: number | null
          created_at?: string
          decision?: string
          dedup_key?: string
          expected_value_cents?: number | null
          guest_id?: string
          id?: string
          org_id?: string
          outcome?: string | null
          outcome_at?: string | null
          priority?: number
          property_id?: string
          purpose?: Database["public"]["Enums"]["contact_purpose"]
          reason?: string | null
          requested_channels?: Database["public"]["Enums"]["contact_channel"][]
          send_at?: string | null
          source?: string
          topic?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "contact_log_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "reservations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contact_log_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "guests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contact_log_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contact_log_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      contact_policies: {
        Row: {
          accelerated_minutes_per_day: number | null
          approval_mode: NonNullable<Json>
          channel_costs: NonNullable<Json>
          created_at: string
          ev_threshold_multiplier: number
          expected_margin_cents: number | null
          gap_horizon_days: number
          id: string
          margin_currency: string
          monthly_cap: number
          occupancy_target: number
          org_id: string
          pressure_threshold: number
          probability_rules: NonNullable<Json>
          property_id: string
          send_from: string
          send_to: string
          silences: NonNullable<Json>
          updated_at: string
          weekend_occupancy_target: number
          weekly_cap: number
          whatsapp_marketing_monthly_cap: number
        }
        ComputedFields: never
        Insert: {
          accelerated_minutes_per_day?: number | null
          approval_mode?: NonNullable<Json>
          channel_costs?: NonNullable<Json>
          created_at?: string
          ev_threshold_multiplier?: number
          expected_margin_cents?: number | null
          gap_horizon_days?: number
          id?: string
          margin_currency?: string
          monthly_cap?: number
          occupancy_target?: number
          org_id: string
          pressure_threshold?: number
          probability_rules?: NonNullable<Json>
          property_id: string
          send_from?: string
          send_to?: string
          silences?: NonNullable<Json>
          updated_at?: string
          weekend_occupancy_target?: number
          weekly_cap?: number
          whatsapp_marketing_monthly_cap?: number
        }
        Update: {
          accelerated_minutes_per_day?: number | null
          approval_mode?: NonNullable<Json>
          channel_costs?: NonNullable<Json>
          created_at?: string
          ev_threshold_multiplier?: number
          expected_margin_cents?: number | null
          gap_horizon_days?: number
          id?: string
          margin_currency?: string
          monthly_cap?: number
          occupancy_target?: number
          org_id?: string
          pressure_threshold?: number
          probability_rules?: NonNullable<Json>
          property_id?: string
          send_from?: string
          send_to?: string
          silences?: NonNullable<Json>
          updated_at?: string
          weekend_occupancy_target?: number
          weekly_cap?: number
          whatsapp_marketing_monthly_cap?: number
        }
        Relationships: [
          {
            foreignKeyName: "contact_policies_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contact_policies_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: true
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      conversations: {
        Row: {
          assigned_user_id: string | null
          awaiting_reply: boolean | null
          bot_mode_override: Database["public"]["Enums"]["bot_mode"] | null
          bot_state: string
          channel: Database["public"]["Enums"]["channel"]
          created_at: string
          external_thread_id: string | null
          extracted_at: string | null
          extracted_message_id: string | null
          free_entry_window_expires_at: string | null
          guest_id: string | null
          id: string
          intent: string | null
          is_demo: boolean
          last_inbound_at: string | null
          last_message_at: string | null
          last_outbound_at: string | null
          lead_score: number | null
          org_id: string
          property_id: string
          referral: Json | null
          sentiment: number | null
          service_window_expires_at: string | null
          status: string
          summary: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          assigned_user_id?: string | null
          awaiting_reply?: never
          bot_mode_override?: Database["public"]["Enums"]["bot_mode"] | null
          bot_state?: string
          channel: Database["public"]["Enums"]["channel"]
          created_at?: string
          external_thread_id?: string | null
          extracted_at?: string | null
          extracted_message_id?: string | null
          free_entry_window_expires_at?: string | null
          guest_id?: string | null
          id?: string
          intent?: string | null
          is_demo?: boolean
          last_inbound_at?: string | null
          last_message_at?: string | null
          last_outbound_at?: string | null
          lead_score?: number | null
          org_id: string
          property_id: string
          referral?: Json | null
          sentiment?: number | null
          service_window_expires_at?: string | null
          status?: string
          summary?: string | null
          updated_at?: string
        }
        Update: {
          assigned_user_id?: string | null
          awaiting_reply?: never
          bot_mode_override?: Database["public"]["Enums"]["bot_mode"] | null
          bot_state?: string
          channel?: Database["public"]["Enums"]["channel"]
          created_at?: string
          external_thread_id?: string | null
          extracted_at?: string | null
          extracted_message_id?: string | null
          free_entry_window_expires_at?: string | null
          guest_id?: string | null
          id?: string
          intent?: string | null
          is_demo?: boolean
          last_inbound_at?: string | null
          last_message_at?: string | null
          last_outbound_at?: string | null
          lead_score?: number | null
          org_id?: string
          property_id?: string
          referral?: Json | null
          sentiment?: number | null
          service_window_expires_at?: string | null
          status?: string
          summary?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversations_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "guests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      copilot_questions: {
        Row: {
          answer: NonNullable<Json>
          created_at: string
          id: string
          org_id: string
          property_id: string
          queries: NonNullable<Json>
          question: string
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          answer: NonNullable<Json>
          created_at?: string
          id?: string
          org_id: string
          property_id: string
          queries?: NonNullable<Json>
          question: string
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          answer?: NonNullable<Json>
          created_at?: string
          id?: string
          org_id?: string
          property_id?: string
          queries?: NonNullable<Json>
          question?: string
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "copilot_questions_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "copilot_questions_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      costs: {
        Row: {
          amount_cents: number
          category: string
          created_at: string
          currency: string
          id: string
          name: string
          org_id: string
          period_month: string
          property_id: string
          recurring: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          category: string
          created_at?: string
          currency?: string
          id?: string
          name: string
          org_id: string
          period_month: string
          property_id: string
          recurring?: boolean
          updated_at?: string
        }
        Update: {
          amount_cents?: number
          category?: string
          created_at?: string
          currency?: string
          id?: string
          name?: string
          org_id?: string
          period_month?: string
          property_id?: string
          recurring?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "costs_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "costs_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      creatives: {
        Row: {
          angle: string | null
          asset_paths: string[]
          brief: NonNullable<Json>
          copy_variants: NonNullable<Json>
          created_at: string
          created_by: string | null
          file_bytes: number | null
          file_mime: string | null
          format: string | null
          hook: string | null
          id: string
          kind: string
          meta_creative_id: string | null
          name: string
          org_id: string
          performance: NonNullable<Json>
          persona_id: string | null
          property_id: string
          source: string
          status: string
          updated_at: string
          wa_message: string | null
        }
        ComputedFields: never
        Insert: {
          angle?: string | null
          asset_paths?: string[]
          brief?: NonNullable<Json>
          copy_variants?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          file_bytes?: number | null
          file_mime?: string | null
          format?: string | null
          hook?: string | null
          id?: string
          kind: string
          meta_creative_id?: string | null
          name: string
          org_id: string
          performance?: NonNullable<Json>
          persona_id?: string | null
          property_id: string
          source?: string
          status?: string
          updated_at?: string
          wa_message?: string | null
        }
        Update: {
          angle?: string | null
          asset_paths?: string[]
          brief?: NonNullable<Json>
          copy_variants?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          file_bytes?: number | null
          file_mime?: string | null
          format?: string | null
          hook?: string | null
          id?: string
          kind?: string
          meta_creative_id?: string | null
          name?: string
          org_id?: string
          performance?: NonNullable<Json>
          persona_id?: string | null
          property_id?: string
          source?: string
          status?: string
          updated_at?: string
          wa_message?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "creatives_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "creatives_persona_fk"
            columns: ["persona_id"]
            isOneToOne: false
            referencedRelation: "personas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "creatives_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      daily_closes: {
        Row: {
          created_at: string
          date: string
          email_status: string | null
          error: string | null
          finished_at: string | null
          id: string
          org_id: string
          property_id: string
          report: NonNullable<Json>
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          date: string
          email_status?: string | null
          error?: string | null
          finished_at?: string | null
          id?: string
          org_id: string
          property_id: string
          report?: NonNullable<Json>
          status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          date?: string
          email_status?: string | null
          error?: string | null
          finished_at?: string | null
          id?: string
          org_id?: string
          property_id?: string
          report?: NonNullable<Json>
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "daily_closes_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "daily_closes_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      email_campaigns: {
        Row: {
          audience_size: number | null
          content: NonNullable<Json>
          created_at: string
          goal: string | null
          id: string
          is_demo: boolean
          name: string
          org_id: string
          paused_reason: string | null
          preview_text: string | null
          property_id: string
          scheduled_at: string | null
          segment_id: string | null
          sent_at: string | null
          source: string
          stats: NonNullable<Json>
          status: string
          subject: string | null
          template_id: string | null
          topic: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          audience_size?: number | null
          content?: NonNullable<Json>
          created_at?: string
          goal?: string | null
          id?: string
          is_demo?: boolean
          name: string
          org_id: string
          paused_reason?: string | null
          preview_text?: string | null
          property_id: string
          scheduled_at?: string | null
          segment_id?: string | null
          sent_at?: string | null
          source?: string
          stats?: NonNullable<Json>
          status?: string
          subject?: string | null
          template_id?: string | null
          topic?: string
          updated_at?: string
        }
        Update: {
          audience_size?: number | null
          content?: NonNullable<Json>
          created_at?: string
          goal?: string | null
          id?: string
          is_demo?: boolean
          name?: string
          org_id?: string
          paused_reason?: string | null
          preview_text?: string | null
          property_id?: string
          scheduled_at?: string | null
          segment_id?: string | null
          sent_at?: string | null
          source?: string
          stats?: NonNullable<Json>
          status?: string
          subject?: string | null
          template_id?: string | null
          topic?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "email_campaigns_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_campaigns_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_campaigns_segment_id_fkey"
            columns: ["segment_id"]
            isOneToOne: false
            referencedRelation: "segments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_campaigns_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "email_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      email_domains: {
        Row: {
          created_at: string
          dkim_ok: boolean
          dmarc_ok: boolean
          domain: string
          from_email: string | null
          from_name: string | null
          id: string
          last_checked_at: string | null
          last_error: string | null
          org_id: string
          property_id: string
          records: NonNullable<Json>
          resend_domain_id: string | null
          spf_ok: boolean
          status: string
          updated_at: string
          verified_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          dkim_ok?: boolean
          dmarc_ok?: boolean
          domain: string
          from_email?: string | null
          from_name?: string | null
          id?: string
          last_checked_at?: string | null
          last_error?: string | null
          org_id: string
          property_id: string
          records?: NonNullable<Json>
          resend_domain_id?: string | null
          spf_ok?: boolean
          status?: string
          updated_at?: string
          verified_at?: string | null
        }
        Update: {
          created_at?: string
          dkim_ok?: boolean
          dmarc_ok?: boolean
          domain?: string
          from_email?: string | null
          from_name?: string | null
          id?: string
          last_checked_at?: string | null
          last_error?: string | null
          org_id?: string
          property_id?: string
          records?: NonNullable<Json>
          resend_domain_id?: string | null
          spf_ok?: boolean
          status?: string
          updated_at?: string
          verified_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "email_domains_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_domains_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      email_events: {
        Row: {
          at: string
          campaign_id: string | null
          created_at: string
          external_id: string | null
          guest_id: string | null
          id: string
          kind: string
          message_id: string | null
          org_id: string
          raw: Json | null
          send_id: string | null
          updated_at: string
          url: string | null
        }
        ComputedFields: never
        Insert: {
          at?: string
          campaign_id?: string | null
          created_at?: string
          external_id?: string | null
          guest_id?: string | null
          id?: string
          kind: string
          message_id?: string | null
          org_id: string
          raw?: Json | null
          send_id?: string | null
          updated_at?: string
          url?: string | null
        }
        Update: {
          at?: string
          campaign_id?: string | null
          created_at?: string
          external_id?: string | null
          guest_id?: string | null
          id?: string
          kind?: string
          message_id?: string | null
          org_id?: string
          raw?: Json | null
          send_id?: string | null
          updated_at?: string
          url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "email_events_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "email_campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_events_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "guests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_events_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_events_send_id_fkey"
            columns: ["send_id"]
            isOneToOne: false
            referencedRelation: "email_sends"
            referencedColumns: ["id"]
          },
        ]
      }
      email_preferences: {
        Row: {
          created_at: string
          guest_id: string
          monthly: boolean
          muted_topics: string[]
          org_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          guest_id: string
          monthly?: boolean
          muted_topics?: string[]
          org_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          guest_id?: string
          monthly?: boolean
          muted_topics?: string[]
          org_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "email_preferences_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: true
            referencedRelation: "guests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_preferences_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      email_sends: {
        Row: {
          attempts: number
          bounced_at: string | null
          campaign_id: string
          claimed_at: string | null
          clicked_at: string | null
          complained_at: string | null
          contact_log_id: string | null
          created_at: string
          delivered_at: string | null
          guest_id: string
          id: string
          not_before: string
          opened_at: string | null
          org_id: string
          property_id: string
          provider_id: string | null
          reason: string | null
          recipient_key: string
          sent_at: string | null
          status: string
          unsubscribed_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          bounced_at?: string | null
          campaign_id: string
          claimed_at?: string | null
          clicked_at?: string | null
          complained_at?: string | null
          contact_log_id?: string | null
          created_at?: string
          delivered_at?: string | null
          guest_id: string
          id?: string
          not_before?: string
          opened_at?: string | null
          org_id: string
          property_id: string
          provider_id?: string | null
          reason?: string | null
          recipient_key: string
          sent_at?: string | null
          status?: string
          unsubscribed_at?: string | null
          updated_at?: string
        }
        Update: {
          attempts?: number
          bounced_at?: string | null
          campaign_id?: string
          claimed_at?: string | null
          clicked_at?: string | null
          complained_at?: string | null
          contact_log_id?: string | null
          created_at?: string
          delivered_at?: string | null
          guest_id?: string
          id?: string
          not_before?: string
          opened_at?: string | null
          org_id?: string
          property_id?: string
          provider_id?: string | null
          reason?: string | null
          recipient_key?: string
          sent_at?: string | null
          status?: string
          unsubscribed_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "email_sends_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "email_campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_sends_contact_log_id_fkey"
            columns: ["contact_log_id"]
            isOneToOne: false
            referencedRelation: "contact_log"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_sends_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "guests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_sends_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_sends_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      email_signups: {
        Row: {
          confirmed_at: string | null
          created_at: string
          email: string
          first_name: string | null
          guest_id: string | null
          id: string
          ip: unknown
          org_id: string
          property_id: string
          status: string
          text_shown: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          confirmed_at?: string | null
          created_at?: string
          email: string
          first_name?: string | null
          guest_id?: string | null
          id?: string
          ip?: unknown
          org_id: string
          property_id: string
          status?: string
          text_shown: string
          updated_at?: string
        }
        Update: {
          confirmed_at?: string | null
          created_at?: string
          email?: string
          first_name?: string | null
          guest_id?: string | null
          id?: string
          ip?: unknown
          org_id?: string
          property_id?: string
          status?: string
          text_shown?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "email_signups_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "guests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_signups_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_signups_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      email_templates: {
        Row: {
          blocks: NonNullable<Json>
          created_at: string
          html_cache: string | null
          id: string
          name: string
          org_id: string
          property_id: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          blocks?: NonNullable<Json>
          created_at?: string
          html_cache?: string | null
          id?: string
          name: string
          org_id: string
          property_id: string
          updated_at?: string
          version?: number
        }
        Update: {
          blocks?: NonNullable<Json>
          created_at?: string
          html_cache?: string | null
          id?: string
          name?: string
          org_id?: string
          property_id?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "email_templates_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_templates_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      eval_runs: {
        Row: {
          cases_total: number
          created_at: string
          id: string
          passed: number
          prompt_version: string | null
          report_path: string | null
          scores: NonNullable<Json>
          suite: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cases_total?: number
          created_at?: string
          id?: string
          passed?: number
          prompt_version?: string | null
          report_path?: string | null
          scores?: NonNullable<Json>
          suite: string
          updated_at?: string
        }
        Update: {
          cases_total?: number
          created_at?: string
          id?: string
          passed?: number
          prompt_version?: string | null
          report_path?: string | null
          scores?: NonNullable<Json>
          suite?: string
          updated_at?: string
        }
        Relationships: []
      }
      events: {
        Row: {
          ad_account_id: string | null
          ad_id: string | null
          ad_platform: Database["public"]["Enums"]["ad_platform"] | null
          adset_id: string | null
          anonymous_id: string | null
          campaign_id: string | null
          channel: string | null
          click_ids: NonNullable<Json>
          confidence: Database["public"]["Enums"]["confidence"]
          created_at: string
          currency: string | null
          dedup_key: string
          guest_id: string | null
          id: string
          name: string
          occurred_at: string
          org_id: string
          properties: NonNullable<Json>
          property_id: string | null
          source: string | null
          updated_at: string
          utm: NonNullable<Json>
          value_cents: number | null
        }
        ComputedFields: never
        Insert: {
          ad_account_id?: string | null
          ad_id?: string | null
          ad_platform?: Database["public"]["Enums"]["ad_platform"] | null
          adset_id?: string | null
          anonymous_id?: string | null
          campaign_id?: string | null
          channel?: string | null
          click_ids?: NonNullable<Json>
          confidence?: Database["public"]["Enums"]["confidence"]
          created_at?: string
          currency?: string | null
          dedup_key: string
          guest_id?: string | null
          id?: string
          name: string
          occurred_at?: string
          org_id: string
          properties?: NonNullable<Json>
          property_id?: string | null
          source?: string | null
          updated_at?: string
          utm?: NonNullable<Json>
          value_cents?: number | null
        }
        Update: {
          ad_account_id?: string | null
          ad_id?: string | null
          ad_platform?: Database["public"]["Enums"]["ad_platform"] | null
          adset_id?: string | null
          anonymous_id?: string | null
          campaign_id?: string | null
          channel?: string | null
          click_ids?: NonNullable<Json>
          confidence?: Database["public"]["Enums"]["confidence"]
          created_at?: string
          currency?: string | null
          dedup_key?: string
          guest_id?: string | null
          id?: string
          name?: string
          occurred_at?: string
          org_id?: string
          properties?: NonNullable<Json>
          property_id?: string | null
          source?: string | null
          updated_at?: string
          utm?: NonNullable<Json>
          value_cents?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "events_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "guests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "events_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "events_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      feedback_items: {
        Row: {
          aspect: string
          created_at: string
          guest_id: string | null
          id: string
          journey_stage: string | null
          org_id: string
          property_id: string
          quote: string | null
          reservation_id: string | null
          segment: string | null
          sentiment: number
          severity: string
          source: string
          source_id: string | null
          unit_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          aspect: string
          created_at?: string
          guest_id?: string | null
          id?: string
          journey_stage?: string | null
          org_id: string
          property_id: string
          quote?: string | null
          reservation_id?: string | null
          segment?: string | null
          sentiment: number
          severity?: string
          source: string
          source_id?: string | null
          unit_id?: string | null
          updated_at?: string
        }
        Update: {
          aspect?: string
          created_at?: string
          guest_id?: string | null
          id?: string
          journey_stage?: string | null
          org_id?: string
          property_id?: string
          quote?: string | null
          reservation_id?: string | null
          segment?: string | null
          sentiment?: number
          severity?: string
          source?: string
          source_id?: string | null
          unit_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "feedback_items_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "guests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "feedback_items_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "feedback_items_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "feedback_items_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "reservations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "feedback_items_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["id"]
          },
        ]
      }
      feedback_notes: {
        Row: {
          body: string
          created_at: string
          created_by: string | null
          guest_id: string | null
          id: string
          is_demo: boolean
          org_id: string
          property_id: string
          reservation_id: string | null
          unit_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          created_by?: string | null
          guest_id?: string | null
          id?: string
          is_demo?: boolean
          org_id: string
          property_id: string
          reservation_id?: string | null
          unit_id?: string | null
          updated_at?: string
        }
        Update: {
          body?: string
          created_at?: string
          created_by?: string | null
          guest_id?: string | null
          id?: string
          is_demo?: boolean
          org_id?: string
          property_id?: string
          reservation_id?: string | null
          unit_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "feedback_notes_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "guests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "feedback_notes_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "feedback_notes_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "feedback_notes_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "reservations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "feedback_notes_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["id"]
          },
        ]
      }
      feedback_reads: {
        Row: {
          attempts: number
          created_at: string
          id: string
          items: number
          org_id: string
          property_id: string
          source: string
          source_id: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          created_at?: string
          id?: string
          items?: number
          org_id: string
          property_id: string
          source: string
          source_id: string
          status: string
          updated_at?: string
        }
        Update: {
          attempts?: number
          created_at?: string
          id?: string
          items?: number
          org_id?: string
          property_id?: string
          source?: string
          source_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "feedback_reads_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "feedback_reads_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      folio_items: {
        Row: {
          amount_cents: number
          created_at: string
          created_by: string | null
          description: string
          folio_id: string
          id: string
          kind: string
          org_id: string
          posted_for: string | null
          quantity: number
          reason: string | null
          source_ref: string | null
          unit_price_cents: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          created_at?: string
          created_by?: string | null
          description: string
          folio_id: string
          id?: string
          kind: string
          org_id: string
          posted_for?: string | null
          quantity?: number
          reason?: string | null
          source_ref?: string | null
          unit_price_cents?: number
          updated_at?: string
        }
        Update: {
          amount_cents?: number
          created_at?: string
          created_by?: string | null
          description?: string
          folio_id?: string
          id?: string
          kind?: string
          org_id?: string
          posted_for?: string | null
          quantity?: number
          reason?: string | null
          source_ref?: string | null
          unit_price_cents?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "folio_items_folio_id_fkey"
            columns: ["folio_id"]
            isOneToOne: false
            referencedRelation: "folios"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "folio_items_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      folios: {
        Row: {
          balance_cents: number
          created_at: string
          currency: string
          guest_id: string | null
          id: string
          kind: string
          label: string | null
          org_id: string
          property_id: string
          reservation_id: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          balance_cents?: number
          created_at?: string
          currency?: string
          guest_id?: string | null
          id?: string
          kind?: string
          label?: string | null
          org_id: string
          property_id: string
          reservation_id?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          balance_cents?: number
          created_at?: string
          currency?: string
          guest_id?: string | null
          id?: string
          kind?: string
          label?: string | null
          org_id?: string
          property_id?: string
          reservation_id?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "folios_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "guests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "folios_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "folios_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "folios_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "reservations"
            referencedColumns: ["id"]
          },
        ]
      }
      gap_fill_proposals: {
        Row: {
          campaign_id: string | null
          created_at: string
          date_from: string
          date_to: string
          decided_at: string | null
          decided_by: string | null
          free_nights: number
          id: string
          is_demo: boolean
          lever: string | null
          occupancy: number
          org_id: string
          property_id: string
          season: string | null
          segment_id: string | null
          status: string
          target: number
          updated_at: string
          weekday_occupancy: number | null
          weekend_occupancy: number | null
          weekend_target: number | null
        }
        ComputedFields: never
        Insert: {
          campaign_id?: string | null
          created_at?: string
          date_from: string
          date_to: string
          decided_at?: string | null
          decided_by?: string | null
          free_nights: number
          id?: string
          is_demo?: boolean
          lever?: string | null
          occupancy: number
          org_id: string
          property_id: string
          season?: string | null
          segment_id?: string | null
          status?: string
          target: number
          updated_at?: string
          weekday_occupancy?: number | null
          weekend_occupancy?: number | null
          weekend_target?: number | null
        }
        Update: {
          campaign_id?: string | null
          created_at?: string
          date_from?: string
          date_to?: string
          decided_at?: string | null
          decided_by?: string | null
          free_nights?: number
          id?: string
          is_demo?: boolean
          lever?: string | null
          occupancy?: number
          org_id?: string
          property_id?: string
          season?: string | null
          segment_id?: string | null
          status?: string
          target?: number
          updated_at?: string
          weekday_occupancy?: number | null
          weekend_occupancy?: number | null
          weekend_target?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "gap_fill_proposals_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "email_campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gap_fill_proposals_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gap_fill_proposals_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gap_fill_proposals_segment_id_fkey"
            columns: ["segment_id"]
            isOneToOne: false
            referencedRelation: "segments"
            referencedColumns: ["id"]
          },
        ]
      }
      guest_file_trash: {
        Row: {
          bucket: string
          created_at: string
          path: string
        }
        ComputedFields: never
        Insert: {
          bucket?: string
          created_at?: string
          path: string
        }
        Update: {
          bucket?: string
          created_at?: string
          path?: string
        }
        Relationships: []
      }
      guest_identities: {
        Row: {
          created_at: string
          first_seen_at: string
          guest_id: string
          id: string
          kind: string
          last_seen_at: string
          org_id: string
          updated_at: string
          value: string
          value_hash: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          first_seen_at?: string
          guest_id: string
          id?: string
          kind: string
          last_seen_at?: string
          org_id: string
          updated_at?: string
          value: string
          value_hash: string
        }
        Update: {
          created_at?: string
          first_seen_at?: string
          guest_id?: string
          id?: string
          kind?: string
          last_seen_at?: string
          org_id?: string
          updated_at?: string
          value?: string
          value_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "guest_identities_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "guests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "guest_identities_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      guest_registrations: {
        Row: {
          address: string | null
          birth_date: string | null
          completed_at: string | null
          completed_via: string | null
          created_at: string
          document_number_encrypted: string | null
          document_photo_path: string | null
          document_type: string | null
          extra: NonNullable<Json>
          first_name: string
          guest_id: string | null
          id: string
          is_primary: boolean
          last_name: string
          nationality: string | null
          org_id: string
          property_id: string
          reservation_id: string
          retain_until: string | null
          rules_accepted_at: string | null
          signature_path: string | null
          updated_at: string
          vehicle_plate: string | null
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          birth_date?: string | null
          completed_at?: string | null
          completed_via?: string | null
          created_at?: string
          document_number_encrypted?: string | null
          document_photo_path?: string | null
          document_type?: string | null
          extra?: NonNullable<Json>
          first_name: string
          guest_id?: string | null
          id?: string
          is_primary?: boolean
          last_name: string
          nationality?: string | null
          org_id: string
          property_id: string
          reservation_id: string
          retain_until?: string | null
          rules_accepted_at?: string | null
          signature_path?: string | null
          updated_at?: string
          vehicle_plate?: string | null
        }
        Update: {
          address?: string | null
          birth_date?: string | null
          completed_at?: string | null
          completed_via?: string | null
          created_at?: string
          document_number_encrypted?: string | null
          document_photo_path?: string | null
          document_type?: string | null
          extra?: NonNullable<Json>
          first_name?: string
          guest_id?: string | null
          id?: string
          is_primary?: boolean
          last_name?: string
          nationality?: string | null
          org_id?: string
          property_id?: string
          reservation_id?: string
          retain_until?: string | null
          rules_accepted_at?: string | null
          signature_path?: string | null
          updated_at?: string
          vehicle_plate?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "guest_registrations_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "guests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "guest_registrations_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "guest_registrations_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "guest_registrations_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "reservations"
            referencedColumns: ["id"]
          },
        ]
      }
      guests: {
        Row: {
          birthday: string | null
          children_ages: number[] | null
          city: string | null
          contact_pressure: number
          country: string | null
          created_at: string
          display_name: string | null
          email: string | null
          erased_at: string | null
          first_name: string | null
          first_seen_at: string
          has_children: boolean | null
          has_pets: boolean | null
          id: string
          is_demo: boolean
          language: string
          last_marketing_contact_at: string | null
          last_name: string | null
          last_seen_at: string
          lifetime_value_cents: number
          merged_into: string | null
          notes: string | null
          org_id: string
          persona_id: string | null
          phone_e164: string | null
          preferences: NonNullable<Json>
          segment: string | null
          stays_count: number
          tags: string[]
          timezone: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          birthday?: string | null
          children_ages?: number[] | null
          city?: string | null
          contact_pressure?: number
          country?: string | null
          created_at?: string
          display_name?: string | null
          email?: string | null
          erased_at?: string | null
          first_name?: string | null
          first_seen_at?: string
          has_children?: boolean | null
          has_pets?: boolean | null
          id?: string
          is_demo?: boolean
          language?: string
          last_marketing_contact_at?: string | null
          last_name?: string | null
          last_seen_at?: string
          lifetime_value_cents?: number
          merged_into?: string | null
          notes?: string | null
          org_id: string
          persona_id?: string | null
          phone_e164?: string | null
          preferences?: NonNullable<Json>
          segment?: string | null
          stays_count?: number
          tags?: string[]
          timezone?: string | null
          updated_at?: string
        }
        Update: {
          birthday?: string | null
          children_ages?: number[] | null
          city?: string | null
          contact_pressure?: number
          country?: string | null
          created_at?: string
          display_name?: string | null
          email?: string | null
          erased_at?: string | null
          first_name?: string | null
          first_seen_at?: string
          has_children?: boolean | null
          has_pets?: boolean | null
          id?: string
          is_demo?: boolean
          language?: string
          last_marketing_contact_at?: string | null
          last_name?: string | null
          last_seen_at?: string
          lifetime_value_cents?: number
          merged_into?: string | null
          notes?: string | null
          org_id?: string
          persona_id?: string | null
          phone_e164?: string | null
          preferences?: NonNullable<Json>
          segment?: string | null
          stays_count?: number
          tags?: string[]
          timezone?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "guests_merged_into_fkey"
            columns: ["merged_into"]
            isOneToOne: false
            referencedRelation: "guests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "guests_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "guests_persona_fk"
            columns: ["persona_id"]
            isOneToOne: false
            referencedRelation: "personas"
            referencedColumns: ["id"]
          },
        ]
      }
      housekeeping_logs: {
        Row: {
          at: string
          created_at: string
          from_status: Database["public"]["Enums"]["housekeeping_status"] | null
          id: string
          notes: string | null
          org_id: string
          property_id: string
          to_status: Database["public"]["Enums"]["housekeeping_status"]
          unit_id: string
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          at?: string
          created_at?: string
          from_status?:
            | Database["public"]["Enums"]["housekeeping_status"]
            | null
          id?: string
          notes?: string | null
          org_id: string
          property_id: string
          to_status: Database["public"]["Enums"]["housekeeping_status"]
          unit_id: string
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          at?: string
          created_at?: string
          from_status?:
            | Database["public"]["Enums"]["housekeeping_status"]
            | null
          id?: string
          notes?: string | null
          org_id?: string
          property_id?: string
          to_status?: Database["public"]["Enums"]["housekeeping_status"]
          unit_id?: string
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "housekeeping_logs_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "housekeeping_logs_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "housekeeping_logs_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["id"]
          },
        ]
      }
      ical_feeds: {
        Row: {
          created_at: string
          direction: string
          export_token: string | null
          id: string
          last_error: string | null
          last_synced_at: string | null
          org_id: string
          property_id: string
          unit_id: string | null
          unit_type_id: string
          updated_at: string
          url: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          direction: string
          export_token?: string | null
          id?: string
          last_error?: string | null
          last_synced_at?: string | null
          org_id: string
          property_id: string
          unit_id?: string | null
          unit_type_id: string
          updated_at?: string
          url?: string | null
        }
        Update: {
          created_at?: string
          direction?: string
          export_token?: string | null
          id?: string
          last_error?: string | null
          last_synced_at?: string | null
          org_id?: string
          property_id?: string
          unit_id?: string | null
          unit_type_id?: string
          updated_at?: string
          url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ical_feeds_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ical_feeds_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ical_feeds_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ical_feeds_unit_type_id_fkey"
            columns: ["unit_type_id"]
            isOneToOne: false
            referencedRelation: "unit_types"
            referencedColumns: ["id"]
          },
        ]
      }
      integrations: {
        Row: {
          created_at: string
          external_ids: NonNullable<Json>
          id: string
          last_check_at: string | null
          last_error: string | null
          org_id: string
          property_id: string | null
          provider: string
          secret_id: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          external_ids?: NonNullable<Json>
          id?: string
          last_check_at?: string | null
          last_error?: string | null
          org_id: string
          property_id?: string | null
          provider: string
          secret_id?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          external_ids?: NonNullable<Json>
          id?: string
          last_check_at?: string | null
          last_error?: string | null
          org_id?: string
          property_id?: string | null
          provider?: string
          secret_id?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "integrations_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "integrations_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_blocks: {
        Row: {
          channel: Database["public"]["Enums"]["booking_channel"] | null
          created_at: string
          ends_on: string
          expires_at: string | null
          external_uid: string | null
          feed_id: string | null
          id: string
          org_id: string
          property_id: string
          quote_id: string | null
          reason: string | null
          source: string
          starts_on: string
          unit_id: string | null
          unit_type_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          channel?: Database["public"]["Enums"]["booking_channel"] | null
          created_at?: string
          ends_on: string
          expires_at?: string | null
          external_uid?: string | null
          feed_id?: string | null
          id?: string
          org_id: string
          property_id: string
          quote_id?: string | null
          reason?: string | null
          source: string
          starts_on: string
          unit_id?: string | null
          unit_type_id: string
          updated_at?: string
        }
        Update: {
          channel?: Database["public"]["Enums"]["booking_channel"] | null
          created_at?: string
          ends_on?: string
          expires_at?: string | null
          external_uid?: string | null
          feed_id?: string | null
          id?: string
          org_id?: string
          property_id?: string
          quote_id?: string | null
          reason?: string | null
          source?: string
          starts_on?: string
          unit_id?: string | null
          unit_type_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "inventory_blocks_feed_fk"
            columns: ["feed_id"]
            isOneToOne: false
            referencedRelation: "ical_feeds"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_blocks_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_blocks_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_blocks_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_blocks_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_blocks_unit_type_id_fkey"
            columns: ["unit_type_id"]
            isOneToOne: false
            referencedRelation: "unit_types"
            referencedColumns: ["id"]
          },
        ]
      }
      invoices: {
        Row: {
          cae: string | null
          cae_due_date: string | null
          created_at: string
          created_by: string | null
          customer_doc_type: number | null
          customer_name: string | null
          customer_tax_condition: string | null
          customer_tax_id: string | null
          environment: string
          error: string | null
          folio_id: string | null
          id: string
          invoice_type: Database["public"]["Enums"]["invoice_type"]
          issued_at: string | null
          issuing_until: string | null
          net_cents: number
          number: number | null
          org_id: string
          pdf_path: string | null
          point_of_sale: number
          property_id: string
          raw: Json | null
          related_invoice_id: string | null
          request_id: string | null
          reservation_id: string | null
          service_from: string | null
          service_to: string | null
          simulated: boolean
          status: string
          total_cents: number
          updated_at: string
          vat_cents: number
        }
        ComputedFields: never
        Insert: {
          cae?: string | null
          cae_due_date?: string | null
          created_at?: string
          created_by?: string | null
          customer_doc_type?: number | null
          customer_name?: string | null
          customer_tax_condition?: string | null
          customer_tax_id?: string | null
          environment?: string
          error?: string | null
          folio_id?: string | null
          id?: string
          invoice_type: Database["public"]["Enums"]["invoice_type"]
          issued_at?: string | null
          issuing_until?: string | null
          net_cents?: number
          number?: number | null
          org_id: string
          pdf_path?: string | null
          point_of_sale: number
          property_id: string
          raw?: Json | null
          related_invoice_id?: string | null
          request_id?: string | null
          reservation_id?: string | null
          service_from?: string | null
          service_to?: string | null
          simulated?: boolean
          status?: string
          total_cents?: number
          updated_at?: string
          vat_cents?: number
        }
        Update: {
          cae?: string | null
          cae_due_date?: string | null
          created_at?: string
          created_by?: string | null
          customer_doc_type?: number | null
          customer_name?: string | null
          customer_tax_condition?: string | null
          customer_tax_id?: string | null
          environment?: string
          error?: string | null
          folio_id?: string | null
          id?: string
          invoice_type?: Database["public"]["Enums"]["invoice_type"]
          issued_at?: string | null
          issuing_until?: string | null
          net_cents?: number
          number?: number | null
          org_id?: string
          pdf_path?: string | null
          point_of_sale?: number
          property_id?: string
          raw?: Json | null
          related_invoice_id?: string | null
          request_id?: string | null
          reservation_id?: string | null
          service_from?: string | null
          service_to?: string | null
          simulated?: boolean
          status?: string
          total_cents?: number
          updated_at?: string
          vat_cents?: number
        }
        Relationships: [
          {
            foreignKeyName: "invoices_folio_id_fkey"
            columns: ["folio_id"]
            isOneToOne: false
            referencedRelation: "folios"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_related_invoice_id_fkey"
            columns: ["related_invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "reservations"
            referencedColumns: ["id"]
          },
        ]
      }
      journey_runs: {
        Row: {
          accelerated_minutes: number | null
          cancel_reason: string | null
          created_at: string
          current_step: number
          guest_id: string | null
          id: string
          journey_id: string
          log: NonNullable<Json>
          next_run_at: string | null
          opportunity_id: string | null
          org_id: string
          property_id: string | null
          reservation_id: string | null
          run_key: string | null
          started_at: string
          status: string
          trigger_run_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          accelerated_minutes?: number | null
          cancel_reason?: string | null
          created_at?: string
          current_step?: number
          guest_id?: string | null
          id?: string
          journey_id: string
          log?: NonNullable<Json>
          next_run_at?: string | null
          opportunity_id?: string | null
          org_id: string
          property_id?: string | null
          reservation_id?: string | null
          run_key?: string | null
          started_at?: string
          status?: string
          trigger_run_id?: string | null
          updated_at?: string
        }
        Update: {
          accelerated_minutes?: number | null
          cancel_reason?: string | null
          created_at?: string
          current_step?: number
          guest_id?: string | null
          id?: string
          journey_id?: string
          log?: NonNullable<Json>
          next_run_at?: string | null
          opportunity_id?: string | null
          org_id?: string
          property_id?: string | null
          reservation_id?: string | null
          run_key?: string | null
          started_at?: string
          status?: string
          trigger_run_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "journey_runs_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "guests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "journey_runs_journey_id_fkey"
            columns: ["journey_id"]
            isOneToOne: false
            referencedRelation: "journeys"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "journey_runs_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "journey_runs_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "journey_runs_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "journey_runs_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "reservations"
            referencedColumns: ["id"]
          },
        ]
      }
      journeys: {
        Row: {
          active: boolean
          created_at: string
          id: string
          key: string
          kind: string
          name: string
          org_id: string
          property_id: string
          steps: NonNullable<Json>
          trigger: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          id?: string
          key: string
          kind?: string
          name: string
          org_id: string
          property_id: string
          steps?: NonNullable<Json>
          trigger?: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          id?: string
          key?: string
          kind?: string
          name?: string
          org_id?: string
          property_id?: string
          steps?: NonNullable<Json>
          trigger?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "journeys_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "journeys_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      knowledge_items: {
        Row: {
          content: string
          created_at: string
          id: string
          org_id: string
          property_id: string
          title: string
          topic: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string
          id?: string
          org_id: string
          property_id: string
          title: string
          topic: string
          updated_at?: string
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          org_id?: string
          property_id?: string
          title?: string
          topic?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "knowledge_items_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "knowledge_items_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      kpi_daily: {
        Row: {
          ad_spend_cents: number
          adr_cents: number | null
          commission_avoided_cents: number
          commission_cents: number
          created_at: string
          date: string
          direct_bookings: number
          extras_revenue_cents: number
          occupancy: number | null
          org_id: string
          ota_bookings: number
          property_id: string
          revpar_cents: number | null
          room_revenue_cents: number
          trevpar_cents: number | null
          units_available: number
          units_sold: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          ad_spend_cents?: number
          adr_cents?: number | null
          commission_avoided_cents?: number
          commission_cents?: number
          created_at?: string
          date: string
          direct_bookings?: number
          extras_revenue_cents?: number
          occupancy?: number | null
          org_id: string
          ota_bookings?: number
          property_id: string
          revpar_cents?: number | null
          room_revenue_cents?: number
          trevpar_cents?: number | null
          units_available?: number
          units_sold?: number
          updated_at?: string
        }
        Update: {
          ad_spend_cents?: number
          adr_cents?: number | null
          commission_avoided_cents?: number
          commission_cents?: number
          created_at?: string
          date?: string
          direct_bookings?: number
          extras_revenue_cents?: number
          occupancy?: number | null
          org_id?: string
          ota_bookings?: number
          property_id?: string
          revpar_cents?: number | null
          room_revenue_cents?: number
          trevpar_cents?: number | null
          units_available?: number
          units_sold?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "kpi_daily_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "kpi_daily_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      memberships: {
        Row: {
          created_at: string
          id: string
          org_id: string
          property_id: string | null
          role: Database["public"]["Enums"]["member_role"]
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          org_id: string
          property_id?: string | null
          role: Database["public"]["Enums"]["member_role"]
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          org_id?: string
          property_id?: string | null
          role?: Database["public"]["Enums"]["member_role"]
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "memberships_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "memberships_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      message_templates: {
        Row: {
          body: string
          category: string
          created_at: string
          examples: NonNullable<Json>
          id: string
          key: string | null
          language: string
          last_synced_at: string | null
          meta_template_id: string | null
          name: string
          org_id: string
          property_id: string
          rejected_reason: string | null
          status: string
          submitted_at: string | null
          updated_at: string
          variables: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          body: string
          category: string
          created_at?: string
          examples?: NonNullable<Json>
          id?: string
          key?: string | null
          language?: string
          last_synced_at?: string | null
          meta_template_id?: string | null
          name: string
          org_id: string
          property_id: string
          rejected_reason?: string | null
          status?: string
          submitted_at?: string | null
          updated_at?: string
          variables?: NonNullable<Json>
        }
        Update: {
          body?: string
          category?: string
          created_at?: string
          examples?: NonNullable<Json>
          id?: string
          key?: string | null
          language?: string
          last_synced_at?: string | null
          meta_template_id?: string | null
          name?: string
          org_id?: string
          property_id?: string
          rejected_reason?: string | null
          status?: string
          submitted_at?: string | null
          updated_at?: string
          variables?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "message_templates_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_templates_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      messages: {
        Row: {
          ai_run_id: string | null
          body: string | null
          conversation_id: string
          cost_micros: number
          created_at: string
          direction: string
          draft_status: string | null
          external_id: string | null
          id: string
          media_path: string | null
          media_type: string | null
          meta: NonNullable<Json>
          org_id: string
          pricing_category: string | null
          sender_type: Database["public"]["Enums"]["sender_type"]
          sender_user_id: string | null
          sent_at: string
          status: string
          transcript: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          ai_run_id?: string | null
          body?: string | null
          conversation_id: string
          cost_micros?: number
          created_at?: string
          direction: string
          draft_status?: string | null
          external_id?: string | null
          id?: string
          media_path?: string | null
          media_type?: string | null
          meta?: NonNullable<Json>
          org_id: string
          pricing_category?: string | null
          sender_type: Database["public"]["Enums"]["sender_type"]
          sender_user_id?: string | null
          sent_at?: string
          status?: string
          transcript?: string | null
          updated_at?: string
        }
        Update: {
          ai_run_id?: string | null
          body?: string | null
          conversation_id?: string
          cost_micros?: number
          created_at?: string
          direction?: string
          draft_status?: string | null
          external_id?: string | null
          id?: string
          media_path?: string | null
          media_type?: string | null
          meta?: NonNullable<Json>
          org_id?: string
          pricing_category?: string | null
          sender_type?: Database["public"]["Enums"]["sender_type"]
          sender_user_id?: string | null
          sent_at?: string
          status?: string
          transcript?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "messages_ai_run_fk"
            columns: ["ai_run_id"]
            isOneToOne: false
            referencedRelation: "ai_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      offer_impressions: {
        Row: {
          accepted: boolean
          accepted_at: string | null
          channel: string
          created_at: string
          guest_id: string | null
          id: string
          offer_id: string
          org_id: string
          property_id: string
          reservation_id: string | null
          revenue_cents: number
          segment: string | null
          shown_at: string
          shown_on: string | null
          updated_at: string
          window: Database["public"]["Enums"]["offer_window"]
        }
        ComputedFields: never
        Insert: {
          accepted?: boolean
          accepted_at?: string | null
          channel: string
          created_at?: string
          guest_id?: string | null
          id?: string
          offer_id: string
          org_id: string
          property_id: string
          reservation_id?: string | null
          revenue_cents?: number
          segment?: string | null
          shown_at?: string
          shown_on?: string | null
          updated_at?: string
          window: Database["public"]["Enums"]["offer_window"]
        }
        Update: {
          accepted?: boolean
          accepted_at?: string | null
          channel?: string
          created_at?: string
          guest_id?: string | null
          id?: string
          offer_id?: string
          org_id?: string
          property_id?: string
          reservation_id?: string | null
          revenue_cents?: number
          segment?: string | null
          shown_at?: string
          shown_on?: string | null
          updated_at?: string
          window?: Database["public"]["Enums"]["offer_window"]
        }
        Relationships: [
          {
            foreignKeyName: "offer_impressions_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "guests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "offer_impressions_offer_id_fkey"
            columns: ["offer_id"]
            isOneToOne: false
            referencedRelation: "offers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "offer_impressions_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "offer_impressions_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "offer_impressions_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "reservations"
            referencedColumns: ["id"]
          },
        ]
      }
      offers: {
        Row: {
          active: boolean
          category: Database["public"]["Enums"]["offer_category"]
          cost_cents: number
          created_at: string
          currency: string
          daily_capacity: number | null
          description: string | null
          id: string
          image_path: string | null
          name: string
          org_id: string
          pay_at_property: boolean | null
          price_cents: number
          property_id: string
          segments: string[]
          updated_at: string
          windows: Database["public"]["Enums"]["offer_window"][]
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          category: Database["public"]["Enums"]["offer_category"]
          cost_cents?: number
          created_at?: string
          currency?: string
          daily_capacity?: number | null
          description?: string | null
          id?: string
          image_path?: string | null
          name: string
          org_id: string
          pay_at_property?: boolean | null
          price_cents?: number
          property_id: string
          segments?: string[]
          updated_at?: string
          windows?: Database["public"]["Enums"]["offer_window"][]
        }
        Update: {
          active?: boolean
          category?: Database["public"]["Enums"]["offer_category"]
          cost_cents?: number
          created_at?: string
          currency?: string
          daily_capacity?: number | null
          description?: string | null
          id?: string
          image_path?: string | null
          name?: string
          org_id?: string
          pay_at_property?: boolean | null
          price_cents?: number
          property_id?: string
          segments?: string[]
          updated_at?: string
          windows?: Database["public"]["Enums"]["offer_window"][]
        }
        Relationships: [
          {
            foreignKeyName: "offers_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "offers_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      opportunities: {
        Row: {
          adults: number | null
          check_in: string | null
          check_out: string | null
          children: number | null
          children_ages: number[] | null
          conversation_id: string | null
          created_at: string
          estimated_value_cents: number | null
          extracted_at: string | null
          guest_id: string | null
          id: string
          is_demo: boolean
          lead_score: number | null
          lost_at: string | null
          lost_reason: string | null
          objections: string[]
          occasion: string | null
          org_id: string
          owner_type: string
          owner_user_id: string | null
          property_id: string
          qualified_at: string | null
          quoted_at: string | null
          score_reasons: NonNullable<Json>
          stage: Database["public"]["Enums"]["opportunity_stage"]
          unit_type_id: string | null
          updated_at: string
          won_at: string | null
        }
        ComputedFields: never
        Insert: {
          adults?: number | null
          check_in?: string | null
          check_out?: string | null
          children?: number | null
          children_ages?: number[] | null
          conversation_id?: string | null
          created_at?: string
          estimated_value_cents?: number | null
          extracted_at?: string | null
          guest_id?: string | null
          id?: string
          is_demo?: boolean
          lead_score?: number | null
          lost_at?: string | null
          lost_reason?: string | null
          objections?: string[]
          occasion?: string | null
          org_id: string
          owner_type?: string
          owner_user_id?: string | null
          property_id: string
          qualified_at?: string | null
          quoted_at?: string | null
          score_reasons?: NonNullable<Json>
          stage?: Database["public"]["Enums"]["opportunity_stage"]
          unit_type_id?: string | null
          updated_at?: string
          won_at?: string | null
        }
        Update: {
          adults?: number | null
          check_in?: string | null
          check_out?: string | null
          children?: number | null
          children_ages?: number[] | null
          conversation_id?: string | null
          created_at?: string
          estimated_value_cents?: number | null
          extracted_at?: string | null
          guest_id?: string | null
          id?: string
          is_demo?: boolean
          lead_score?: number | null
          lost_at?: string | null
          lost_reason?: string | null
          objections?: string[]
          occasion?: string | null
          org_id?: string
          owner_type?: string
          owner_user_id?: string | null
          property_id?: string
          qualified_at?: string | null
          quoted_at?: string | null
          score_reasons?: NonNullable<Json>
          stage?: Database["public"]["Enums"]["opportunity_stage"]
          unit_type_id?: string | null
          updated_at?: string
          won_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "opportunities_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunities_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "guests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunities_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunities_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunities_unit_type_id_fkey"
            columns: ["unit_type_id"]
            isOneToOne: false
            referencedRelation: "unit_types"
            referencedColumns: ["id"]
          },
        ]
      }
      orders: {
        Row: {
          client_ref: string | null
          created_at: string
          currency: string
          guest_id: string | null
          id: string
          items: NonNullable<Json>
          mp_order_id: string | null
          offer_impression_id: string | null
          org_id: string
          paid_at: string | null
          payment: string
          payment_link: string | null
          property_id: string
          reservation_id: string | null
          service_date: string | null
          status: string
          total_cents: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          client_ref?: string | null
          created_at?: string
          currency?: string
          guest_id?: string | null
          id?: string
          items?: NonNullable<Json>
          mp_order_id?: string | null
          offer_impression_id?: string | null
          org_id: string
          paid_at?: string | null
          payment?: string
          payment_link?: string | null
          property_id: string
          reservation_id?: string | null
          service_date?: string | null
          status?: string
          total_cents?: number
          updated_at?: string
        }
        Update: {
          client_ref?: string | null
          created_at?: string
          currency?: string
          guest_id?: string | null
          id?: string
          items?: NonNullable<Json>
          mp_order_id?: string | null
          offer_impression_id?: string | null
          org_id?: string
          paid_at?: string | null
          payment?: string
          payment_link?: string | null
          property_id?: string
          reservation_id?: string | null
          service_date?: string | null
          status?: string
          total_cents?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "orders_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "guests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_offer_impression_id_fkey"
            columns: ["offer_impression_id"]
            isOneToOne: false
            referencedRelation: "offer_impressions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "reservations"
            referencedColumns: ["id"]
          },
        ]
      }
      organizations: {
        Row: {
          created_at: string
          id: string
          is_demo: boolean
          kind: Database["public"]["Enums"]["org_kind"]
          name: string
          settings: NonNullable<Json>
          slug: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_demo?: boolean
          kind?: Database["public"]["Enums"]["org_kind"]
          name: string
          settings?: NonNullable<Json>
          slug: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          is_demo?: boolean
          kind?: Database["public"]["Enums"]["org_kind"]
          name?: string
          settings?: NonNullable<Json>
          slug?: string
          updated_at?: string
        }
        Relationships: []
      }
      outbox: {
        Row: {
          attempts: number
          created_at: string
          dedup_key: string
          id: string
          kind: Database["public"]["Enums"]["outbox_kind"]
          last_error: string | null
          next_attempt_at: string
          org_id: string
          payload: NonNullable<Json>
          property_id: string | null
          response: Json | null
          sent_at: string | null
          simulated: boolean
          status: Database["public"]["Enums"]["outbox_status"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          created_at?: string
          dedup_key: string
          id?: string
          kind: Database["public"]["Enums"]["outbox_kind"]
          last_error?: string | null
          next_attempt_at?: string
          org_id: string
          payload: NonNullable<Json>
          property_id?: string | null
          response?: Json | null
          sent_at?: string | null
          simulated?: boolean
          status?: Database["public"]["Enums"]["outbox_status"]
          updated_at?: string
        }
        Update: {
          attempts?: number
          created_at?: string
          dedup_key?: string
          id?: string
          kind?: Database["public"]["Enums"]["outbox_kind"]
          last_error?: string | null
          next_attempt_at?: string
          org_id?: string
          payload?: NonNullable<Json>
          property_id?: string | null
          response?: Json | null
          sent_at?: string | null
          simulated?: boolean
          status?: Database["public"]["Enums"]["outbox_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "outbox_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "outbox_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      overbooking_alerts: {
        Row: {
          conflicting_reservation_id: string | null
          created_at: string
          detected_at: string
          id: string
          notes: string | null
          org_id: string
          property_id: string
          reservation_id: string | null
          resolution: string
          resolved_at: string | null
          resolved_by: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          conflicting_reservation_id?: string | null
          created_at?: string
          detected_at?: string
          id?: string
          notes?: string | null
          org_id: string
          property_id: string
          reservation_id?: string | null
          resolution?: string
          resolved_at?: string | null
          resolved_by?: string | null
          updated_at?: string
        }
        Update: {
          conflicting_reservation_id?: string | null
          created_at?: string
          detected_at?: string
          id?: string
          notes?: string | null
          org_id?: string
          property_id?: string
          reservation_id?: string | null
          resolution?: string
          resolved_at?: string | null
          resolved_by?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "overbooking_alerts_conflicting_reservation_id_fkey"
            columns: ["conflicting_reservation_id"]
            isOneToOne: false
            referencedRelation: "reservations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "overbooking_alerts_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "overbooking_alerts_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "overbooking_alerts_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "reservations"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_price_rules: {
        Row: {
          adjustment_pct: number
          created_at: string
          id: string
          method: string
          org_id: string
          property_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          adjustment_pct?: number
          created_at?: string
          id?: string
          method: string
          org_id: string
          property_id: string
          updated_at?: string
        }
        Update: {
          adjustment_pct?: number
          created_at?: string
          id?: string
          method?: string
          org_id?: string
          property_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "payment_price_rules_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_price_rules_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      payments: {
        Row: {
          amount_cents: number
          cash_session_id: string | null
          created_at: string
          currency: string
          fee_cents: number
          folio_id: string | null
          id: string
          method_detail: string | null
          org_id: string
          paid_at: string | null
          property_id: string
          provider: string
          provider_payment_id: string | null
          quote_id: string | null
          raw: Json | null
          reservation_id: string | null
          status: Database["public"]["Enums"]["payment_status"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          cash_session_id?: string | null
          created_at?: string
          currency?: string
          fee_cents?: number
          folio_id?: string | null
          id?: string
          method_detail?: string | null
          org_id: string
          paid_at?: string | null
          property_id: string
          provider: string
          provider_payment_id?: string | null
          quote_id?: string | null
          raw?: Json | null
          reservation_id?: string | null
          status?: Database["public"]["Enums"]["payment_status"]
          updated_at?: string
        }
        Update: {
          amount_cents?: number
          cash_session_id?: string | null
          created_at?: string
          currency?: string
          fee_cents?: number
          folio_id?: string | null
          id?: string
          method_detail?: string | null
          org_id?: string
          paid_at?: string | null
          property_id?: string
          provider?: string
          provider_payment_id?: string | null
          quote_id?: string | null
          raw?: Json | null
          reservation_id?: string | null
          status?: Database["public"]["Enums"]["payment_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "payments_cash_session_id_fkey"
            columns: ["cash_session_id"]
            isOneToOne: false
            referencedRelation: "cash_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_folio_id_fkey"
            columns: ["folio_id"]
            isOneToOne: false
            referencedRelation: "folios"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "reservations"
            referencedColumns: ["id"]
          },
        ]
      }
      personas: {
        Row: {
          avg_value_cents: number | null
          best_offers: NonNullable<Json>
          brief: NonNullable<Json>
          cluster_key: string | null
          created_at: string
          description: string | null
          generated_at: string
          id: string
          name: string
          org_id: string
          property_id: string
          size: number | null
          traits: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          avg_value_cents?: number | null
          best_offers?: NonNullable<Json>
          brief?: NonNullable<Json>
          cluster_key?: string | null
          created_at?: string
          description?: string | null
          generated_at?: string
          id?: string
          name: string
          org_id: string
          property_id: string
          size?: number | null
          traits?: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          avg_value_cents?: number | null
          best_offers?: NonNullable<Json>
          brief?: NonNullable<Json>
          cluster_key?: string | null
          created_at?: string
          description?: string | null
          generated_at?: string
          id?: string
          name?: string
          org_id?: string
          property_id?: string
          size?: number | null
          traits?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "personas_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "personas_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      policies: {
        Row: {
          created_at: string
          id: string
          org_id: string
          property_id: string
          structured: NonNullable<Json>
          text: string
          topic: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          org_id: string
          property_id: string
          structured?: NonNullable<Json>
          text: string
          topic: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          org_id?: string
          property_id?: string
          structured?: NonNullable<Json>
          text?: string
          topic?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "policies_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "policies_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      price_matches: {
        Row: {
          booking_cents: number | null
          check_in: string
          check_out: string
          conversation_id: string | null
          created_at: string
          currency: string
          detail: string | null
          discount_cents: number
          id: string
          limit_cents: number | null
          message_id: string | null
          normal_cents: number
          org_id: string
          outcome: string
          property_id: string
          quote_id: string | null
          refundable: boolean | null
          unit_type_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          booking_cents?: number | null
          check_in: string
          check_out: string
          conversation_id?: string | null
          created_at?: string
          currency: string
          detail?: string | null
          discount_cents?: never
          id?: string
          limit_cents?: number | null
          message_id?: string | null
          normal_cents: number
          org_id: string
          outcome: string
          property_id: string
          quote_id?: string | null
          refundable?: boolean | null
          unit_type_id?: string | null
          updated_at?: string
        }
        Update: {
          booking_cents?: number | null
          check_in?: string
          check_out?: string
          conversation_id?: string | null
          created_at?: string
          currency?: string
          detail?: string | null
          discount_cents?: never
          id?: string
          limit_cents?: number | null
          message_id?: string | null
          normal_cents?: number
          org_id?: string
          outcome?: string
          property_id?: string
          quote_id?: string | null
          refundable?: boolean | null
          unit_type_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "price_matches_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "price_matches_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "price_matches_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "price_matches_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "price_matches_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "price_matches_unit_type_id_fkey"
            columns: ["unit_type_id"]
            isOneToOne: false
            referencedRelation: "unit_types"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          email: string | null
          full_name: string | null
          phone_e164: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email?: string | null
          full_name?: string | null
          phone_e164?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          email?: string | null
          full_name?: string | null
          phone_e164?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      properties: {
        Row: {
          city: string | null
          country: string
          created_at: string
          currency: string
          id: string
          is_demo: boolean
          name: string
          org_id: string
          province: string | null
          settings: NonNullable<Json>
          slug: string
          source_of_truth: Database["public"]["Enums"]["availability_source"]
          timezone: string
          type: Database["public"]["Enums"]["property_type"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          city?: string | null
          country?: string
          created_at?: string
          currency?: string
          id?: string
          is_demo?: boolean
          name: string
          org_id: string
          province?: string | null
          settings?: NonNullable<Json>
          slug: string
          source_of_truth?: Database["public"]["Enums"]["availability_source"]
          timezone?: string
          type?: Database["public"]["Enums"]["property_type"]
          updated_at?: string
        }
        Update: {
          city?: string | null
          country?: string
          created_at?: string
          currency?: string
          id?: string
          is_demo?: boolean
          name?: string
          org_id?: string
          province?: string | null
          settings?: NonNullable<Json>
          slug?: string
          source_of_truth?: Database["public"]["Enums"]["availability_source"]
          timezone?: string
          type?: Database["public"]["Enums"]["property_type"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "properties_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      qr_access_attempts: {
        Row: {
          created_at: string
          id: string
          ip_hash: string
          ok: boolean
          org_id: string
          property_id: string
          unit_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          ip_hash: string
          ok?: boolean
          org_id: string
          property_id: string
          unit_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          ip_hash?: string
          ok?: boolean
          org_id?: string
          property_id?: string
          unit_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "qr_access_attempts_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "qr_access_attempts_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "qr_access_attempts_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["id"]
          },
        ]
      }
      quote_followups: {
        Row: {
          body: string | null
          cancel_reason: string | null
          channel: Database["public"]["Enums"]["contact_channel"] | null
          contact_log_id: string | null
          conversation_id: string | null
          created_at: string
          due_at: string
          guest_id: string | null
          id: string
          is_demo: boolean
          message_id: string | null
          opportunity_id: string | null
          org_id: string
          property_id: string
          quote_id: string | null
          sent_at: string | null
          skip_reason: string | null
          status: string
          step: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          cancel_reason?: string | null
          channel?: Database["public"]["Enums"]["contact_channel"] | null
          contact_log_id?: string | null
          conversation_id?: string | null
          created_at?: string
          due_at: string
          guest_id?: string | null
          id?: string
          is_demo?: boolean
          message_id?: string | null
          opportunity_id?: string | null
          org_id: string
          property_id: string
          quote_id?: string | null
          sent_at?: string | null
          skip_reason?: string | null
          status?: string
          step: string
          updated_at?: string
        }
        Update: {
          body?: string | null
          cancel_reason?: string | null
          channel?: Database["public"]["Enums"]["contact_channel"] | null
          contact_log_id?: string | null
          conversation_id?: string | null
          created_at?: string
          due_at?: string
          guest_id?: string | null
          id?: string
          is_demo?: boolean
          message_id?: string | null
          opportunity_id?: string | null
          org_id?: string
          property_id?: string
          quote_id?: string | null
          sent_at?: string | null
          skip_reason?: string | null
          status?: string
          step?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "quote_followups_contact_log_id_fkey"
            columns: ["contact_log_id"]
            isOneToOne: false
            referencedRelation: "contact_log"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quote_followups_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quote_followups_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "guests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quote_followups_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quote_followups_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quote_followups_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quote_followups_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quote_followups_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
        ]
      }
      quotes: {
        Row: {
          attribution: NonNullable<Json>
          availability_verified: boolean
          created_at: string
          created_by_type: string
          currency: string
          deposit_cents: number
          expired_at: string | null
          extras: NonNullable<Json>
          guest_id: string | null
          hold_count: number
          id: string
          items: NonNullable<Json>
          language: string
          mp_order_id: string | null
          mp_past_order_ids: string[]
          opportunity_id: string | null
          org_id: string
          paid_at: string | null
          payment_link: string | null
          payment_link_expires_at: string | null
          payment_options: NonNullable<Json>
          property_id: string
          status: string
          subtotal_cents: number
          total_cents: number
          updated_at: string
          valid_until: string | null
        }
        ComputedFields: never
        Insert: {
          attribution?: NonNullable<Json>
          availability_verified?: boolean
          created_at?: string
          created_by_type?: string
          currency?: string
          deposit_cents?: number
          expired_at?: string | null
          extras?: NonNullable<Json>
          guest_id?: string | null
          hold_count?: number
          id?: string
          items?: NonNullable<Json>
          language?: string
          mp_order_id?: string | null
          mp_past_order_ids?: string[]
          opportunity_id?: string | null
          org_id: string
          paid_at?: string | null
          payment_link?: string | null
          payment_link_expires_at?: string | null
          payment_options?: NonNullable<Json>
          property_id: string
          status?: string
          subtotal_cents?: number
          total_cents?: number
          updated_at?: string
          valid_until?: string | null
        }
        Update: {
          attribution?: NonNullable<Json>
          availability_verified?: boolean
          created_at?: string
          created_by_type?: string
          currency?: string
          deposit_cents?: number
          expired_at?: string | null
          extras?: NonNullable<Json>
          guest_id?: string | null
          hold_count?: number
          id?: string
          items?: NonNullable<Json>
          language?: string
          mp_order_id?: string | null
          mp_past_order_ids?: string[]
          opportunity_id?: string | null
          org_id?: string
          paid_at?: string | null
          payment_link?: string | null
          payment_link_expires_at?: string | null
          payment_options?: NonNullable<Json>
          property_id?: string
          status?: string
          subtotal_cents?: number
          total_cents?: number
          updated_at?: string
          valid_until?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "quotes_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "guests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quotes_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quotes_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quotes_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      rate_plans: {
        Row: {
          active: boolean
          cancellation_policy: NonNullable<Json>
          created_at: string
          deposit_pct: number
          id: string
          includes: string | null
          name: string
          org_id: string
          property_id: string
          refundable: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          cancellation_policy?: NonNullable<Json>
          created_at?: string
          deposit_pct?: number
          id?: string
          includes?: string | null
          name: string
          org_id: string
          property_id: string
          refundable?: boolean
          updated_at?: string
        }
        Update: {
          active?: boolean
          cancellation_policy?: NonNullable<Json>
          created_at?: string
          deposit_pct?: number
          id?: string
          includes?: string | null
          name?: string
          org_id?: string
          property_id?: string
          refundable?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "rate_plans_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rate_plans_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      rate_suggestions: {
        Row: {
          created_at: string
          currency: string
          date_from: string
          date_to: string
          decided_at: string | null
          decided_by: string | null
          id: string
          org_id: string
          pct: number
          price_from_cents: number | null
          price_to_cents: number | null
          property_id: string
          reasons: NonNullable<Json>
          status: string
          unit_type_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          currency?: string
          date_from: string
          date_to: string
          decided_at?: string | null
          decided_by?: string | null
          id?: string
          org_id: string
          pct: number
          price_from_cents?: number | null
          price_to_cents?: number | null
          property_id: string
          reasons?: NonNullable<Json>
          status?: string
          unit_type_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          currency?: string
          date_from?: string
          date_to?: string
          decided_at?: string | null
          decided_by?: string | null
          id?: string
          org_id?: string
          pct?: number
          price_from_cents?: number | null
          price_to_cents?: number | null
          property_id?: string
          reasons?: NonNullable<Json>
          status?: string
          unit_type_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "rate_suggestions_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rate_suggestions_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rate_suggestions_unit_type_id_fkey"
            columns: ["unit_type_id"]
            isOneToOne: false
            referencedRelation: "unit_types"
            referencedColumns: ["id"]
          },
        ]
      }
      rates: {
        Row: {
          created_at: string
          currency: string
          date: string
          extra_adult_cents: number
          extra_child_cents: number
          id: string
          org_id: string
          price_cents: number
          property_id: string
          rate_plan_id: string
          unit_type_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          currency?: string
          date: string
          extra_adult_cents?: number
          extra_child_cents?: number
          id?: string
          org_id: string
          price_cents: number
          property_id: string
          rate_plan_id: string
          unit_type_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          currency?: string
          date?: string
          extra_adult_cents?: number
          extra_child_cents?: number
          id?: string
          org_id?: string
          price_cents?: number
          property_id?: string
          rate_plan_id?: string
          unit_type_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "rates_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rates_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rates_rate_plan_id_fkey"
            columns: ["rate_plan_id"]
            isOneToOne: false
            referencedRelation: "rate_plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rates_unit_type_id_fkey"
            columns: ["unit_type_id"]
            isOneToOne: false
            referencedRelation: "unit_types"
            referencedColumns: ["id"]
          },
        ]
      }
      reports: {
        Row: {
          created_at: string
          email_status: string | null
          facts: NonNullable<Json>
          id: string
          is_demo: boolean
          org_id: string
          owner_text: NonNullable<Json>
          period_from: string
          period_to: string
          property_id: string
          sent_at: string | null
          technical_text: NonNullable<Json>
          updated_at: string
          whatsapp_status: string | null
          written_by: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email_status?: string | null
          facts: NonNullable<Json>
          id?: string
          is_demo?: boolean
          org_id: string
          owner_text: NonNullable<Json>
          period_from: string
          period_to: string
          property_id: string
          sent_at?: string | null
          technical_text: NonNullable<Json>
          updated_at?: string
          whatsapp_status?: string | null
          written_by?: string
        }
        Update: {
          created_at?: string
          email_status?: string | null
          facts?: NonNullable<Json>
          id?: string
          is_demo?: boolean
          org_id?: string
          owner_text?: NonNullable<Json>
          period_from?: string
          period_to?: string
          property_id?: string
          sent_at?: string | null
          technical_text?: NonNullable<Json>
          updated_at?: string
          whatsapp_status?: string | null
          written_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "reports_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reports_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      reservation_groups: {
        Row: {
          contact_guest_id: string | null
          created_at: string
          id: string
          name: string
          notes: string | null
          org_id: string
          property_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          contact_guest_id?: string | null
          created_at?: string
          id?: string
          name: string
          notes?: string | null
          org_id: string
          property_id: string
          updated_at?: string
        }
        Update: {
          contact_guest_id?: string | null
          created_at?: string
          id?: string
          name?: string
          notes?: string | null
          org_id?: string
          property_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "reservation_groups_contact_guest_id_fkey"
            columns: ["contact_guest_id"]
            isOneToOne: false
            referencedRelation: "guests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reservation_groups_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reservation_groups_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      reservation_units: {
        Row: {
          active: boolean
          created_at: string
          id: string
          org_id: string
          property_id: string
          reservation_id: string
          stay: unknown
          unit_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          id?: string
          org_id: string
          property_id: string
          reservation_id: string
          stay: unknown
          unit_id: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          id?: string
          org_id?: string
          property_id?: string
          reservation_id?: string
          stay?: unknown
          unit_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "reservation_units_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reservation_units_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reservation_units_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "reservations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reservation_units_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["id"]
          },
        ]
      }
      reservations: {
        Row: {
          adults: number
          arrival_time: string | null
          balance_cents: number | null
          cancel_reason: string | null
          cancelled_at: string | null
          channel: Database["public"]["Enums"]["booking_channel"]
          channex_booking_id: string | null
          check_in: string
          check_out: string
          checked_in_at: string | null
          checked_out_at: string | null
          children: number
          children_ages: number[] | null
          created_at: string
          currency: string
          external_ref: string | null
          extras_revenue_cents: number
          folio_extras_cents: number
          group_id: string | null
          guest_id: string | null
          guest_token: string
          id: string
          is_demo: boolean
          key_info: string | null
          nights: number | null
          opportunity_id: string | null
          org_id: string
          ota_commission_pct: number
          paid_cents: number
          property_id: string
          quote_id: string | null
          rate_plan_id: string | null
          room_revenue_cents: number
          special_requests: string | null
          status: Database["public"]["Enums"]["reservation_status"]
          total_cents: number
          unit_type_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          adults?: number
          arrival_time?: string | null
          balance_cents?: never
          cancel_reason?: string | null
          cancelled_at?: string | null
          channel: Database["public"]["Enums"]["booking_channel"]
          channex_booking_id?: string | null
          check_in: string
          check_out: string
          checked_in_at?: string | null
          checked_out_at?: string | null
          children?: number
          children_ages?: number[] | null
          created_at?: string
          currency?: string
          external_ref?: string | null
          extras_revenue_cents?: number
          folio_extras_cents?: number
          group_id?: string | null
          guest_id?: string | null
          guest_token?: string
          id?: string
          is_demo?: boolean
          key_info?: string | null
          nights?: never
          opportunity_id?: string | null
          org_id: string
          ota_commission_pct?: number
          paid_cents?: number
          property_id: string
          quote_id?: string | null
          rate_plan_id?: string | null
          room_revenue_cents?: number
          special_requests?: string | null
          status?: Database["public"]["Enums"]["reservation_status"]
          total_cents?: number
          unit_type_id: string
          updated_at?: string
        }
        Update: {
          adults?: number
          arrival_time?: string | null
          balance_cents?: never
          cancel_reason?: string | null
          cancelled_at?: string | null
          channel?: Database["public"]["Enums"]["booking_channel"]
          channex_booking_id?: string | null
          check_in?: string
          check_out?: string
          checked_in_at?: string | null
          checked_out_at?: string | null
          children?: number
          children_ages?: number[] | null
          created_at?: string
          currency?: string
          external_ref?: string | null
          extras_revenue_cents?: number
          folio_extras_cents?: number
          group_id?: string | null
          guest_id?: string | null
          guest_token?: string
          id?: string
          is_demo?: boolean
          key_info?: string | null
          nights?: never
          opportunity_id?: string | null
          org_id?: string
          ota_commission_pct?: number
          paid_cents?: number
          property_id?: string
          quote_id?: string | null
          rate_plan_id?: string | null
          room_revenue_cents?: number
          special_requests?: string | null
          status?: Database["public"]["Enums"]["reservation_status"]
          total_cents?: number
          unit_type_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "reservations_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "reservation_groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reservations_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "guests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reservations_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reservations_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reservations_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reservations_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reservations_rate_plan_id_fkey"
            columns: ["rate_plan_id"]
            isOneToOne: false
            referencedRelation: "rate_plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reservations_unit_type_id_fkey"
            columns: ["unit_type_id"]
            isOneToOne: false
            referencedRelation: "unit_types"
            referencedColumns: ["id"]
          },
        ]
      }
      restrictions: {
        Row: {
          channel: Database["public"]["Enums"]["booking_channel"] | null
          closed: boolean
          closed_to_arrival: boolean
          closed_to_departure: boolean
          created_at: string
          date: string
          id: string
          max_advance_days: number | null
          max_nights: number | null
          min_advance_days: number | null
          min_nights: number | null
          org_id: string
          property_id: string
          rate_plan_id: string | null
          unit_type_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          channel?: Database["public"]["Enums"]["booking_channel"] | null
          closed?: boolean
          closed_to_arrival?: boolean
          closed_to_departure?: boolean
          created_at?: string
          date: string
          id?: string
          max_advance_days?: number | null
          max_nights?: number | null
          min_advance_days?: number | null
          min_nights?: number | null
          org_id: string
          property_id: string
          rate_plan_id?: string | null
          unit_type_id: string
          updated_at?: string
        }
        Update: {
          channel?: Database["public"]["Enums"]["booking_channel"] | null
          closed?: boolean
          closed_to_arrival?: boolean
          closed_to_departure?: boolean
          created_at?: string
          date?: string
          id?: string
          max_advance_days?: number | null
          max_nights?: number | null
          min_advance_days?: number | null
          min_nights?: number | null
          org_id?: string
          property_id?: string
          rate_plan_id?: string | null
          unit_type_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "restrictions_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "restrictions_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "restrictions_rate_plan_id_fkey"
            columns: ["rate_plan_id"]
            isOneToOne: false
            referencedRelation: "rate_plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "restrictions_unit_type_id_fkey"
            columns: ["unit_type_id"]
            isOneToOne: false
            referencedRelation: "unit_types"
            referencedColumns: ["id"]
          },
        ]
      }
      retargeting_audiences: {
        Row: {
          created_at: string
          external_id: string | null
          fingerprint: string | null
          id: string
          last_error: string | null
          last_synced_at: string | null
          name: string
          org_id: string
          property_id: string
          simulated: boolean
          size: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          external_id?: string | null
          fingerprint?: string | null
          id?: string
          last_error?: string | null
          last_synced_at?: string | null
          name: string
          org_id: string
          property_id: string
          simulated?: boolean
          size?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          external_id?: string | null
          fingerprint?: string | null
          id?: string
          last_error?: string | null
          last_synced_at?: string | null
          name?: string
          org_id?: string
          property_id?: string
          simulated?: boolean
          size?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "retargeting_audiences_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "retargeting_audiences_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      retargeting_members: {
        Row: {
          audience_id: string
          created_at: string
          guest_id: string
          org_id: string
          until: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          audience_id: string
          created_at?: string
          guest_id: string
          org_id: string
          until: string
          updated_at?: string
        }
        Update: {
          audience_id?: string
          created_at?: string
          guest_id?: string
          org_id?: string
          until?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "retargeting_members_audience_id_fkey"
            columns: ["audience_id"]
            isOneToOne: false
            referencedRelation: "retargeting_audiences"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "retargeting_members_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "guests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "retargeting_members_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      reviews: {
        Row: {
          author: string | null
          created_at: string
          external_id: string | null
          id: string
          org_id: string
          platform: string
          property_id: string
          published_at: string | null
          rating: number | null
          responded_at: string | null
          response: string | null
          text: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          author?: string | null
          created_at?: string
          external_id?: string | null
          id?: string
          org_id: string
          platform: string
          property_id: string
          published_at?: string | null
          rating?: number | null
          responded_at?: string | null
          response?: string | null
          text?: string | null
          updated_at?: string
        }
        Update: {
          author?: string | null
          created_at?: string
          external_id?: string | null
          id?: string
          org_id?: string
          platform?: string
          property_id?: string
          published_at?: string | null
          rating?: number | null
          responded_at?: string | null
          response?: string | null
          text?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "reviews_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reviews_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      rule_runs: {
        Row: {
          action_taken: string | null
          created_at: string
          details: NonNullable<Json>
          dry_run: boolean
          evaluated_at: string
          id: string
          matched: boolean
          org_id: string
          rule_id: string
          target_external_id: string | null
          target_level: string | null
          target_name: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          action_taken?: string | null
          created_at?: string
          details?: NonNullable<Json>
          dry_run?: boolean
          evaluated_at?: string
          id?: string
          matched?: boolean
          org_id: string
          rule_id: string
          target_external_id?: string | null
          target_level?: string | null
          target_name?: string | null
          updated_at?: string
        }
        Update: {
          action_taken?: string | null
          created_at?: string
          details?: NonNullable<Json>
          dry_run?: boolean
          evaluated_at?: string
          id?: string
          matched?: boolean
          org_id?: string
          rule_id?: string
          target_external_id?: string | null
          target_level?: string | null
          target_name?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "rule_runs_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rule_runs_rule_id_fkey"
            columns: ["rule_id"]
            isOneToOne: false
            referencedRelation: "automation_rules"
            referencedColumns: ["id"]
          },
        ]
      }
      segments: {
        Row: {
          created_at: string
          definition: NonNullable<Json>
          id: string
          name: string
          org_id: string
          property_id: string
          refreshed_at: string | null
          size_cached: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          definition?: NonNullable<Json>
          id?: string
          name: string
          org_id: string
          property_id: string
          refreshed_at?: string | null
          size_cached?: number | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          definition?: NonNullable<Json>
          id?: string
          name?: string
          org_id?: string
          property_id?: string
          refreshed_at?: string | null
          size_cached?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "segments_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "segments_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      suppressions: {
        Row: {
          at: string
          channel: string
          created_at: string
          guest_id: string
          id: string
          org_id: string
          reason: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          at?: string
          channel: string
          created_at?: string
          guest_id: string
          id?: string
          org_id: string
          reason: string
          updated_at?: string
        }
        Update: {
          at?: string
          channel?: string
          created_at?: string
          guest_id?: string
          id?: string
          org_id?: string
          reason?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "suppressions_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "guests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "suppressions_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      survey_responses: {
        Row: {
          answers: NonNullable<Json>
          created_at: string
          guest_id: string | null
          id: string
          nps: number | null
          org_id: string
          property_id: string
          reservation_id: string | null
          score: number | null
          survey_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          answers?: NonNullable<Json>
          created_at?: string
          guest_id?: string | null
          id?: string
          nps?: number | null
          org_id: string
          property_id: string
          reservation_id?: string | null
          score?: number | null
          survey_id: string
          updated_at?: string
        }
        Update: {
          answers?: NonNullable<Json>
          created_at?: string
          guest_id?: string | null
          id?: string
          nps?: number | null
          org_id?: string
          property_id?: string
          reservation_id?: string | null
          score?: number | null
          survey_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "survey_responses_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "guests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "survey_responses_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "survey_responses_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "survey_responses_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "reservations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "survey_responses_survey_id_fkey"
            columns: ["survey_id"]
            isOneToOne: false
            referencedRelation: "surveys"
            referencedColumns: ["id"]
          },
        ]
      }
      surveys: {
        Row: {
          created_at: string
          id: string
          kind: string
          org_id: string
          property_id: string
          questions: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          kind: string
          org_id: string
          property_id: string
          questions?: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          kind?: string
          org_id?: string
          property_id?: string
          questions?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "surveys_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "surveys_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      tasks: {
        Row: {
          assigned_user_id: string | null
          completed_at: string | null
          created_at: string
          details: string | null
          due_at: string | null
          id: string
          org_id: string
          origin: string
          overdue_notified_at: string | null
          photo_path: string | null
          priority: string
          property_id: string
          reservation_id: string | null
          source_ref: string | null
          status: Database["public"]["Enums"]["task_status"]
          title: string
          type: Database["public"]["Enums"]["task_type"]
          unit_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          assigned_user_id?: string | null
          completed_at?: string | null
          created_at?: string
          details?: string | null
          due_at?: string | null
          id?: string
          org_id: string
          origin?: string
          overdue_notified_at?: string | null
          photo_path?: string | null
          priority?: string
          property_id: string
          reservation_id?: string | null
          source_ref?: string | null
          status?: Database["public"]["Enums"]["task_status"]
          title: string
          type: Database["public"]["Enums"]["task_type"]
          unit_id?: string | null
          updated_at?: string
        }
        Update: {
          assigned_user_id?: string | null
          completed_at?: string | null
          created_at?: string
          details?: string | null
          due_at?: string | null
          id?: string
          org_id?: string
          origin?: string
          overdue_notified_at?: string | null
          photo_path?: string | null
          priority?: string
          property_id?: string
          reservation_id?: string | null
          source_ref?: string | null
          status?: Database["public"]["Enums"]["task_status"]
          title?: string
          type?: Database["public"]["Enums"]["task_type"]
          unit_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tasks_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "reservations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["id"]
          },
        ]
      }
      tracking_refs: {
        Row: {
          anonymous_id: string
          claimed_at: string | null
          click_ids: NonNullable<Json>
          code: string
          created_at: string
          guest_id: string | null
          id: string
          org_id: string
          property_id: string
          updated_at: string
          utm: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          anonymous_id: string
          claimed_at?: string | null
          click_ids?: NonNullable<Json>
          code: string
          created_at?: string
          guest_id?: string | null
          id?: string
          org_id: string
          property_id: string
          updated_at?: string
          utm?: NonNullable<Json>
        }
        Update: {
          anonymous_id?: string
          claimed_at?: string | null
          click_ids?: NonNullable<Json>
          code?: string
          created_at?: string
          guest_id?: string | null
          id?: string
          org_id?: string
          property_id?: string
          updated_at?: string
          utm?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "tracking_refs_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "guests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tracking_refs_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tracking_refs_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      unit_types: {
        Row: {
          amenities: NonNullable<Json>
          beds: NonNullable<Json>
          created_at: string
          description: string | null
          id: string
          max_adults: number
          max_children: number
          max_occupancy: number
          name: string
          org_id: string
          photos: string[]
          property_id: string
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amenities?: NonNullable<Json>
          beds?: NonNullable<Json>
          created_at?: string
          description?: string | null
          id?: string
          max_adults?: number
          max_children?: number
          max_occupancy?: number
          name: string
          org_id: string
          photos?: string[]
          property_id: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          amenities?: NonNullable<Json>
          beds?: NonNullable<Json>
          created_at?: string
          description?: string | null
          id?: string
          max_adults?: number
          max_children?: number
          max_occupancy?: number
          name?: string
          org_id?: string
          photos?: string[]
          property_id?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "unit_types_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "unit_types_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      units: {
        Row: {
          active: boolean
          code: string
          created_at: string
          floor: string | null
          housekeeping_status: Database["public"]["Enums"]["housekeeping_status"]
          id: string
          name: string
          notes: string | null
          org_id: string
          property_id: string
          unit_type_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          code?: string
          created_at?: string
          floor?: string | null
          housekeeping_status?: Database["public"]["Enums"]["housekeeping_status"]
          id?: string
          name: string
          notes?: string | null
          org_id: string
          property_id: string
          unit_type_id: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          code?: string
          created_at?: string
          floor?: string | null
          housekeeping_status?: Database["public"]["Enums"]["housekeeping_status"]
          id?: string
          name?: string
          notes?: string | null
          org_id?: string
          property_id?: string
          unit_type_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "units_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "units_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "units_unit_type_id_fkey"
            columns: ["unit_type_id"]
            isOneToOne: false
            referencedRelation: "unit_types"
            referencedColumns: ["id"]
          },
        ]
      }
      webhook_events: {
        Row: {
          created_at: string
          error: string | null
          external_id: string
          id: string
          payload: NonNullable<Json>
          processed_at: string | null
          provider: string
          received_at: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          error?: string | null
          external_id: string
          id?: string
          payload: NonNullable<Json>
          processed_at?: string | null
          provider: string
          received_at?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          error?: string | null
          external_id?: string
          id?: string
          payload?: NonNullable<Json>
          processed_at?: string | null
          provider?: string
          received_at?: string
          updated_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      ad_leads: {
        Args: { p_from: string; p_property_id: string; p_to: string }
        Returns: {
          ad_id: string
          adset_id: string
          campaign_id: string
          day: string
          deposit: boolean
          deposit_confidence: Database["public"]["Enums"]["confidence"]
          deposit_day: string
          id: string
          origin_confidence: Database["public"]["Enums"]["confidence"]
          platform: Database["public"]["Enums"]["ad_platform"]
          qualified: boolean
          revenue_ars_cents: number
          revenue_usd_cents: number
        }[]
      }
      ad_spend: {
        Args: { p_account_id: string; p_from: string; p_to: string }
        Returns: {
          clicks: number
          conversations_started: number
          days: number
          external_id: string
          impressions: number
          level: string
          outbound_clicks: number
          platform_conversion_value_cents: number
          platform_conversions: number
          reach: number
          spend_cents: number
          video_3s_views: number
          video_thruplays: number
        }[]
      }
      add_cash_movement: {
        Args: {
          p_amount_cents: number
          p_description: string
          p_kind: string
          p_ref: string
          p_session_id: string
          p_user?: string
        }
        Returns: string
      }
      ai_spend_micros: {
        Args: { p_property_id: string; p_since: string }
        Returns: number
      }
      apply_quote_payment: {
        Args: { p_payment_id: string; p_reservation_id: string }
        Returns: undefined
      }
      assign_personas: { Args: { p_property_id: string }; Returns: number }
      audience_guests: {
        Args: { p_audience_id: string }
        Returns: {
          email: string
          guest_id: string
          phone_e164: string
        }[]
      }
      availability: {
        Args: {
          p_channel?: Database["public"]["Enums"]["booking_channel"]
          p_check_in: string
          p_check_out: string
          p_property_id: string
        }
        Returns: {
          available: number
          night: string
          unit_type_id: string
          units_blocked: number
          units_booked: number
          units_total: number
          verified: boolean
        }[]
      }
      block_unit: {
        Args: {
          p_ends_on: string
          p_reason?: string
          p_source?: string
          p_starts_on: string
          p_unit_id: string
        }
        Returns: string
      }
      can_manage_team: { Args: { p_org: string }; Returns: boolean }
      can_read: { Args: { area: string; target: string }; Returns: boolean }
      can_see_property: {
        Args: { p_org: string; p_property: string }
        Returns: boolean
      }
      can_view_guest_docs: {
        Args: { p_org: string; p_property: string }
        Returns: boolean
      }
      cancel_guest_order: {
        Args: { p_order_id: string; p_reason: string; p_user: string }
        Returns: undefined
      }
      cash_session_expected: { Args: { p_session_id: string }; Returns: Json }
      check_in_reservation: {
        Args: {
          p_allow_dirty?: boolean
          p_key_info?: string
          p_reservation_id: string
          p_today: string
          p_user?: string
        }
        Returns: undefined
      }
      check_out_reservation: {
        Args: {
          p_allow_balance?: boolean
          p_reason?: string
          p_reservation_id: string
          p_user?: string
        }
        Returns: number
      }
      claim_conversions: {
        Args: { p_limit?: number; p_now?: string; p_property_id?: string }
        Returns: {
          attempts: number
          created_at: string
          dedup_key: string
          id: string
          kind: Database["public"]["Enums"]["outbox_kind"]
          last_error: string | null
          next_attempt_at: string
          org_id: string
          payload: NonNullable<Json>
          property_id: string | null
          response: Json | null
          sent_at: string | null
          simulated: boolean
          status: Database["public"]["Enums"]["outbox_status"]
          updated_at: string
        }[]
        SetofOptions: {
          from: "*"
          to: "outbox"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      claim_email_sends: {
        Args: { p_campaign_id: string; p_limit: number }
        Returns: {
          attempts: number
          bounced_at: string | null
          campaign_id: string
          claimed_at: string | null
          clicked_at: string | null
          complained_at: string | null
          contact_log_id: string | null
          created_at: string
          delivered_at: string | null
          guest_id: string
          id: string
          not_before: string
          opened_at: string | null
          org_id: string
          property_id: string
          provider_id: string | null
          reason: string | null
          recipient_key: string
          sent_at: string | null
          status: string
          unsubscribed_at: string | null
          updated_at: string
        }[]
        SetofOptions: {
          from: "*"
          to: "email_sends"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      click_id_coverage: {
        Args: { p_property_id: string; p_since: string }
        Returns: {
          channel: string
          leads: number
          with_click_id: number
        }[]
      }
      close_cash_session: {
        Args: {
          p_counted: Json
          p_notes?: string
          p_session_id: string
          p_user?: string
        }
        Returns: number
      }
      contact_panel: {
        Args: { p_from: string; p_property_id: string }
        Returns: Json
      }
      conversion_health: {
        Args: { p_property_id: string; p_since: string }
        Returns: {
          kind: Database["public"]["Enums"]["outbox_kind"]
          last_sent_at: string
          simulated: boolean
          status: Database["public"]["Enums"]["outbox_status"]
          total: number
        }[]
      }
      copilot_query: {
        Args: { p_property_id: string; p_sql: string }
        Returns: Json
      }
      create_client_property: {
        Args: {
          p_access_level?: Database["public"]["Enums"]["agency_access_level"]
          p_city: string
          p_client_name: string
          p_property_name: string
          p_property_slug: string
          p_province: string
          p_type: Database["public"]["Enums"]["property_type"]
        }
        Returns: string
      }
      draft_invoice: {
        Args: {
          p_data: Json
          p_request_id: string
          p_reservation_id: string
          p_user?: string
        }
        Returns: string
      }
      email_block_reason: { Args: { p_guest_id: string }; Returns: string }
      email_campaign_stats: {
        Args: { p_property_id: string }
        Returns: {
          bookings: number
          bounced: number
          campaign_id: string
          clicked: number
          complained: number
          delivered: number
          failed: number
          opened: number
          pending: number
          real_bookings: number
          recipients: number
          rejected: number
          revenue_ars_cents: number
          revenue_usd_cents: number
          sent: number
          simulated: number
          unsubscribed: number
          verified_bookings: number
        }[]
      }
      email_usage: {
        Args: { p_property_id: string }
        Returns: {
          account_today: number
          send_days: number
          sent_today: number
        }[]
      }
      ensure_main_folio: { Args: { p_reservation_id: string }; Returns: string }
      erase_guest: { Args: { p_guest: string }; Returns: Json }
      fail_feedback: {
        Args: { p_property_id: string; p_source: string; p_source_id: string }
        Returns: undefined
      }
      folio_charge: {
        Args: {
          p_date?: string
          p_description: string
          p_folio_id?: string
          p_kind: string
          p_quantity: number
          p_reason?: string
          p_ref: string
          p_reservation_id: string
          p_unit_price_cents: number
          p_user?: string
        }
        Returns: string
      }
      folio_payment: {
        Args: {
          p_amount_cents: number
          p_detail?: string
          p_folio_id?: string
          p_method: string
          p_ref: string
          p_refund?: boolean
          p_reservation_id: string
          p_user?: string
        }
        Returns: string
      }
      guest_docs_key: { Args: Record<PropertyKey, never>; Returns: string }
      has_direct_role: {
        Args: {
          roles: Database["public"]["Enums"]["member_role"][]
          target: string
        }
        Returns: boolean
      }
      has_finance_access: { Args: { target: string }; Returns: boolean }
      has_org_access: { Args: { target: string }; Returns: boolean }
      has_org_role: {
        Args: {
          roles: Database["public"]["Enums"]["member_role"][]
          target: string
        }
        Returns: boolean
      }
      has_property_access: { Args: { target: string }; Returns: boolean }
      hold_inventory: {
        Args: {
          p_max_holds?: number
          p_minutes: number
          p_quote_id: string
          p_replaces?: string
        }
        Returns: Json
      }
      inventory_free: {
        Args: {
          p_channel?: Database["public"]["Enums"]["booking_channel"]
          p_check_in: string
          p_check_out: string
          p_exclude?: string
          p_unit_type_id: string
        }
        Returns: number
      }
      is_agency_member: {
        Args: { roles: Database["public"]["Enums"]["member_role"][] }
        Returns: boolean
      }
      is_property_limited: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      merge_guests: {
        Args: { p_primary: string; p_secondary: string }
        Returns: undefined
      }
      move_reservation: {
        Args: {
          p_check_in: string
          p_check_out: string
          p_reservation_id: string
          p_unit_id?: string
          p_unit_type_id?: string
        }
        Returns: undefined
      }
      my_property_ids: { Args: Record<PropertyKey, never>; Returns: string[] }
      my_property_ids_as: {
        Args: { p_roles: Database["public"]["Enums"]["member_role"][] }
        Returns: string[]
      }
      occupancy_by_day: {
        Args: { p_from: string; p_property_id: string; p_to: string }
        Returns: {
          day: string
          sold: number
          units: number
        }[]
      }
      offer_learning: {
        Args: { p_property_id: string }
        Returns: {
          accepted: number
          offer_id: string
          segment: string
          shown: number
          window: Database["public"]["Enums"]["offer_window"]
        }[]
      }
      offer_priors: {
        Args: Record<PropertyKey, never>
        Returns: {
          accepted: number
          category: Database["public"]["Enums"]["offer_category"]
          shown: number
          window: Database["public"]["Enums"]["offer_window"]
        }[]
      }
      offer_units_taken: {
        Args: { p_date: string; p_offer_id: string }
        Returns: number
      }
      open_cash_session: {
        Args: {
          p_opening_cents: number
          p_property_id: string
          p_user?: string
        }
        Returns: string
      }
      open_guest_file: {
        Args: { p_id: string; p_kind: string }
        Returns: string
      }
      orgs_with_role: {
        Args: { p_roles: Database["public"]["Enums"]["member_role"][] }
        Returns: string[]
      }
      pending_feedback: {
        Args: { p_limit?: number; p_property_id: string }
        Returns: {
          adults: number
          body: string
          children: number
          context: string
          guest_id: string
          reservation_id: string
          said_at: string
          source: string
          source_id: string
          unit_id: string
        }[]
      }
      persona_clusters: { Args: { p_property_id: string }; Returns: Json }
      place_guest_order: {
        Args: {
          p_date: string
          p_impression_id?: string
          p_offer_id: string
          p_payment: string
          p_quantity: number
          p_ref: string
          p_reservation_id: string
        }
        Returns: string
      }
      post_room_nights: {
        Args: { p_reservation_id: string; p_until: string; p_user?: string }
        Returns: number
      }
      rate_facts: {
        Args: { p_days?: number; p_property_id: string }
        Returns: {
          currency: string
          day: string
          free: number
          last_year: number
          price_cents: number
          sold: number
          unit_type_id: string
          units: number
        }[]
      }
      read_guest_documents: {
        Args: { p_ids: string[]; p_purpose: string }
        Returns: {
          document_number: string
          registration_id: string
        }[]
      }
      read_secret: { Args: { p_id: string }; Returns: string }
      readable_orgs: { Args: { p_area: string }; Returns: string[] }
      refresh_kpi_daily: {
        Args: { p_from: string; p_property_id: string; p_to: string }
        Returns: number
      }
      register_ota_overbooking: {
        Args: {
          p_check_in: string
          p_check_out: string
          p_existing_reservation_id?: string
          p_notes?: string
          p_property_id: string
          p_reservation?: Json
          p_unit_type_id: string
        }
        Returns: Json
      }
      reserve_inventory: {
        Args: {
          p_check_in: string
          p_check_out: string
          p_property_id: string
          p_reservation?: Json
          p_unit_id?: string
          p_unit_type_id: string
        }
        Returns: string
      }
      response_times: {
        Args: { p_from: string; p_property_id: string }
        Returns: {
          avg_seconds: number
          band: string
          channel: Database["public"]["Enums"]["channel"]
          first_median_seconds: number
          first_replies: number
          median_seconds: number
          replies: number
          responder: Database["public"]["Enums"]["sender_type"]
        }[]
      }
      revenue_outlook: { Args: { p_property_id: string }; Returns: Json }
      revenue_panel: {
        Args: { p_from: string; p_property_id: string; p_to: string }
        Returns: Json
      }
      satisfaction_map: {
        Args: { p_from: string; p_property_id: string }
        Returns: Json
      }
      save_feedback: {
        Args: {
          p_guest_id: string
          p_items: Json
          p_property_id: string
          p_reservation_id: string
          p_said_at: string
          p_segment: string
          p_source: string
          p_source_id: string
          p_unit_id: string
        }
        Returns: boolean
      }
      save_guest_registrations: {
        Args: {
          p_arrival_time?: string
          p_people: Json
          p_reservation_id: string
          p_retain_until: string
          p_rules_accepted?: boolean
          p_user?: string
          p_via: string
        }
        Returns: string[]
      }
      segment_guests: {
        Args: { p_property_id: string; p_rules: Json }
        Returns: {
          block_reason: string
          guest_id: string
        }[]
      }
      segment_summary: {
        Args: { p_property_id: string; p_rules: Json }
        Returns: {
          no_consent: number
          no_email: number
          reachable: number
          suppressed: number
          total: number
        }[]
      }
      set_unit_housekeeping: {
        Args: {
          p_notes?: string
          p_status: Database["public"]["Enums"]["housekeeping_status"]
          p_unit_id: string
          p_user?: string
        }
        Returns: boolean
      }
      settle_no_show: {
        Args: { p_reservation_id: string; p_user?: string }
        Returns: undefined
      }
      split_folio: {
        Args: {
          p_amount_cents?: number
          p_item_ids?: string[]
          p_label: string
          p_ref: string
          p_reservation_id: string
          p_user?: string
        }
        Returns: string
      }
      start_email_campaign: { Args: { p_campaign_id: string }; Returns: number }
      store_secret: {
        Args: { p_description?: string; p_name: string; p_secret: string }
        Returns: string
      }
      unit_is_free: {
        Args: {
          p_check_in: string
          p_check_out: string
          p_exclude?: string
          p_unit_id: string
        }
        Returns: boolean
      }
      user_org_ids: { Args: Record<PropertyKey, never>; Returns: string[] }
    }
    Enums: {
      ad_platform: "meta" | "google" | "tiktok"
      agency_access_level: "full" | "commercial"
      availability_source: "internal" | "channex" | "pxsol" | "ical_only"
      booking_channel:
        | "direct_whatsapp"
        | "direct_web"
        | "direct_phone"
        | "direct_instagram"
        | "direct_email"
        | "booking"
        | "airbnb"
        | "expedia"
        | "despegar"
        | "google"
        | "agoda"
        | "hostelworld"
        | "agency"
        | "walk_in"
        | "other"
      bot_mode: "off" | "shadow" | "copilot" | "autopilot"
      channel: "whatsapp" | "instagram" | "webchat" | "email" | "phone"
      confidence: "verified" | "proxy" | "hypothesis"
      contact_channel:
        | "whatsapp_session"
        | "email"
        | "whatsapp_invite"
        | "retargeting"
        | "whatsapp_template_marketing"
        | "whatsapp_template_utility"
      contact_purpose: "marketing" | "relationship" | "service" | "recovery"
      housekeeping_status: "dirty" | "clean" | "inspected" | "out_of_service"
      invoice_type: "A" | "B" | "C" | "NC_A" | "NC_B" | "NC_C"
      member_role:
        | "owner"
        | "manager"
        | "reception"
        | "sales"
        | "housekeeping"
        | "maintenance"
        | "agency_admin"
        | "agency_analyst"
        | "destination_viewer"
      offer_category:
        | "food"
        | "drinks"
        | "kids"
        | "spa"
        | "experience"
        | "upgrade"
        | "late_checkout"
        | "early_checkin"
        | "transfer"
        | "gift"
        | "other"
      offer_window:
        | "booking"
        | "pre_arrival_7d"
        | "pre_arrival_72h"
        | "pre_arrival_24h"
        | "arrival_day"
        | "first_evening"
        | "mid_stay"
        | "pre_checkout"
        | "post_stay"
      opportunity_stage:
        | "new"
        | "qualified"
        | "quoted"
        | "deposit_pending"
        | "confirmed"
        | "lost"
      org_kind: "agency" | "client" | "destination"
      outbox_kind:
        | "meta_capi_web"
        | "meta_capi_messaging"
        | "google_click_conversion"
        | "google_enhanced_conversion"
        | "tiktok_event"
        | "ga4_event"
        | "whatsapp_message"
        | "email"
        | "channex_ari"
        | "meta_custom_audience"
      outbox_status: "pending" | "sent" | "failed" | "dead" | "skipped"
      payment_status:
        | "pending"
        | "approved"
        | "rejected"
        | "refunded"
        | "cancelled"
      property_type:
        | "hotel"
        | "cabins"
        | "apart_hotel"
        | "boutique"
        | "hostel"
        | "other"
      reservation_status:
        | "tentative"
        | "confirmed"
        | "checked_in"
        | "checked_out"
        | "cancelled"
        | "no_show"
      sender_type: "guest" | "ai" | "human" | "system"
      task_status: "open" | "in_progress" | "done" | "cancelled"
      task_type:
        | "housekeeping"
        | "maintenance"
        | "request"
        | "incident"
        | "recovery"
        | "sales_followup"
        | "overbooking"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      ad_platform: ["meta", "google", "tiktok"],
      agency_access_level: ["full", "commercial"],
      availability_source: ["internal", "channex", "pxsol", "ical_only"],
      booking_channel: [
        "direct_whatsapp",
        "direct_web",
        "direct_phone",
        "direct_instagram",
        "direct_email",
        "booking",
        "airbnb",
        "expedia",
        "despegar",
        "google",
        "agoda",
        "hostelworld",
        "agency",
        "walk_in",
        "other",
      ],
      bot_mode: ["off", "shadow", "copilot", "autopilot"],
      channel: ["whatsapp", "instagram", "webchat", "email", "phone"],
      confidence: ["verified", "proxy", "hypothesis"],
      contact_channel: [
        "whatsapp_session",
        "email",
        "whatsapp_invite",
        "retargeting",
        "whatsapp_template_marketing",
        "whatsapp_template_utility",
      ],
      contact_purpose: ["marketing", "relationship", "service", "recovery"],
      housekeeping_status: ["dirty", "clean", "inspected", "out_of_service"],
      invoice_type: ["A", "B", "C", "NC_A", "NC_B", "NC_C"],
      member_role: [
        "owner",
        "manager",
        "reception",
        "sales",
        "housekeeping",
        "maintenance",
        "agency_admin",
        "agency_analyst",
        "destination_viewer",
      ],
      offer_category: [
        "food",
        "drinks",
        "kids",
        "spa",
        "experience",
        "upgrade",
        "late_checkout",
        "early_checkin",
        "transfer",
        "gift",
        "other",
      ],
      offer_window: [
        "booking",
        "pre_arrival_7d",
        "pre_arrival_72h",
        "pre_arrival_24h",
        "arrival_day",
        "first_evening",
        "mid_stay",
        "pre_checkout",
        "post_stay",
      ],
      opportunity_stage: [
        "new",
        "qualified",
        "quoted",
        "deposit_pending",
        "confirmed",
        "lost",
      ],
      org_kind: ["agency", "client", "destination"],
      outbox_kind: [
        "meta_capi_web",
        "meta_capi_messaging",
        "google_click_conversion",
        "google_enhanced_conversion",
        "tiktok_event",
        "ga4_event",
        "whatsapp_message",
        "email",
        "channex_ari",
        "meta_custom_audience",
      ],
      outbox_status: ["pending", "sent", "failed", "dead", "skipped"],
      payment_status: [
        "pending",
        "approved",
        "rejected",
        "refunded",
        "cancelled",
      ],
      property_type: [
        "hotel",
        "cabins",
        "apart_hotel",
        "boutique",
        "hostel",
        "other",
      ],
      reservation_status: [
        "tentative",
        "confirmed",
        "checked_in",
        "checked_out",
        "cancelled",
        "no_show",
      ],
      sender_type: ["guest", "ai", "human", "system"],
      task_status: ["open", "in_progress", "done", "cancelled"],
      task_type: [
        "housekeeping",
        "maintenance",
        "request",
        "incident",
        "recovery",
        "sales_followup",
        "overbooking",
      ],
    },
  },
} as const
