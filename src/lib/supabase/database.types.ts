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
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      can_see_property: {
        Args: { p_org: string; p_property: string }
        Returns: boolean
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
      is_agency_member: {
        Args: { roles: Database["public"]["Enums"]["member_role"][] }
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
      outbox_status: "pending" | "sent" | "failed" | "dead"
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
      outbox_status: ["pending", "sent", "failed", "dead"],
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
