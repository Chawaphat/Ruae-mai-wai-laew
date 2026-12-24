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
      categories: {
        Row: {
          color: string | null
          created_at: string
          icon: string | null
          id: string
          is_monthly: boolean
          is_saving: boolean
          name: string
          type: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          color?: string | null
          created_at?: string
          icon?: string | null
          id?: string
          is_monthly?: boolean
          is_saving?: boolean
          name: string
          type: string
          user_id: string
        }
        Update: {
          color?: string | null
          created_at?: string
          icon?: string | null
          id?: string
          is_monthly?: boolean
          is_saving?: boolean
          name?: string
          type?: string
          user_id?: string
        }
        Relationships: []
      }
      merchants: {
        Row: {
          auto_categorize: boolean
          category_id: string | null
          contact_id: string | null
          created_at: string
          id: string
          is_hidden: boolean
          merchant_name: string
          normalized_name: string
          representative_description: string
          transaction_type: string
          treatment_id: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auto_categorize?: boolean
          category_id?: string | null
          contact_id?: string | null
          created_at?: string
          id?: string
          is_hidden?: boolean
          merchant_name: string
          normalized_name: string
          representative_description: string
          transaction_type: string
          treatment_id?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          auto_categorize?: boolean
          category_id?: string | null
          contact_id?: string | null
          created_at?: string
          id?: string
          is_hidden?: boolean
          merchant_name?: string
          normalized_name?: string
          representative_description?: string
          transaction_type?: string
          treatment_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "merchants_category_fkey"
            columns: ["category_id", "user_id", "transaction_type"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id", "user_id", "type"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          cycle_start_day: number
          display_name: string | null
          id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          cycle_start_day?: number
          display_name?: string | null
          id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          cycle_start_day?: number
          display_name?: string | null
          id?: string
          updated_at?: string
        }
        Relationships: []
      }
      statement_imports: {
        Row: {
          account_holder_name: string | null
          bank_name: string | null
          created_at: string
          file_hash: string
          file_name: string | null
          id: string
          statement_period_end: string | null
          statement_period_start: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          account_holder_name?: string | null
          bank_name?: string | null
          created_at?: string
          file_hash: string
          file_name?: string | null
          id?: string
          statement_period_end?: string | null
          statement_period_start?: string | null
          user_id: string
        }
        Update: {
          account_holder_name?: string | null
          bank_name?: string | null
          created_at?: string
          file_hash?: string
          file_name?: string | null
          id?: string
          statement_period_end?: string | null
          statement_period_start?: string | null
          user_id?: string
        }
        Relationships: []
      }
      transactions: {
        Row: {
          amount: number
          balance: number | null
          category_id: string | null
          created_at: string
          description: string
          id: string
          import_id: string
          merchant_id: string | null
          note: string | null
          transaction_date: string
          transaction_time: string | null
          transaction_type: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          balance?: number | null
          category_id?: string | null
          created_at?: string
          description?: string
          id?: string
          import_id: string
          merchant_id?: string | null
          note?: string | null
          transaction_date: string
          transaction_time?: string | null
          transaction_type: string
          updated_at?: string
          user_id: string
        }
        Update: {
          amount?: number
          balance?: number | null
          category_id?: string | null
          created_at?: string
          description?: string
          id?: string
          import_id?: string
          merchant_id?: string | null
          note?: string | null
          transaction_date?: string
          transaction_time?: string | null
          transaction_type?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "transactions_category_fkey"
            columns: ["category_id", "user_id", "transaction_type"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id", "user_id", "type"]
          },
          {
            foreignKeyName: "transactions_import_fkey"
            columns: ["import_id", "user_id"]
            isOneToOne: false
            referencedRelation: "statement_imports"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "transactions_merchant_fkey"
            columns: ["merchant_id", "user_id", "transaction_type"]
            isOneToOne: false
            referencedRelation: "merchants"
            referencedColumns: ["id", "user_id", "transaction_type"]
          },
        ]
      }
      contacts: {
        Row: {
          created_at: string
          id: string
          is_archived: boolean
          name: string
          note: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          is_archived?: boolean
          name: string
          note?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          is_archived?: boolean
          name?: string
          note?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      expense_settlements: {
        Row: {
          amount: number
          created_at: string
          expense_split_id: string
          id: string
          note: string | null
          settled_on: string
          transaction_id: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          amount: number
          created_at?: string
          expense_split_id: string
          id?: string
          note?: string | null
          settled_on: string
          transaction_id?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          expense_split_id?: string
          id?: string
          note?: string | null
          settled_on?: string
          transaction_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      expense_splits: {
        Row: {
          contact_id: string | null
          created_at: string
          id: string
          is_owner: boolean
          participant_name_snapshot: string
          shared_expense_id: string
          share_amount: number
          updated_at: string
          user_id: string
        }
        Insert: {
          contact_id?: string | null
          created_at?: string
          id?: string
          is_owner?: boolean
          participant_name_snapshot: string
          shared_expense_id: string
          share_amount: number
          updated_at?: string
          user_id: string
        }
        Update: {
          contact_id?: string | null
          created_at?: string
          id?: string
          is_owner?: boolean
          participant_name_snapshot?: string
          shared_expense_id?: string
          share_amount?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      shared_expenses: {
        Row: {
          created_at: string
          expense_date: string
          id: string
          note: string | null
          split_method: string
          title: string
          total_amount: number
          transaction_id: string
          transaction_type: string
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          expense_date: string
          id?: string
          note?: string | null
          split_method: string
          title: string
          total_amount: number
          transaction_id: string
          transaction_type?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          expense_date?: string
          id?: string
          note?: string | null
          split_method?: string
          title?: string
          total_amount?: number
          transaction_id?: string
          transaction_type?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      transaction_allocations: {
        Row: {
          amount: number
          category_id: string | null
          created_at: string
          id: string
          note: string | null
          transaction_id: string
          treatment_id: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          amount: number
          category_id?: string | null
          created_at?: string
          id?: string
          note?: string | null
          transaction_id: string
          treatment_id?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          amount?: number
          category_id?: string | null
          created_at?: string
          id?: string
          note?: string | null
          transaction_id?: string
          treatment_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      treatments: {
        Row: {
          cancelled_at: string | null
          contact_id: string | null
          created_at: string
          expected_amount: number | null
          id: string
          is_acknowledged: boolean
          is_cancelled: boolean
          kind: string
          note: string | null
          savings_account_id: string | null
          title: string
          updated_at: string
          user_id: string
        }
        Insert: {
          cancelled_at?: string | null
          contact_id?: string | null
          created_at?: string
          expected_amount?: number | null
          id?: string
          is_acknowledged?: boolean
          is_cancelled?: boolean
          kind: string
          note?: string | null
          savings_account_id?: string | null
          title: string
          updated_at?: string
          user_id: string
        }
        Update: {
          cancelled_at?: string | null
          contact_id?: string | null
          created_at?: string
          expected_amount?: number | null
          id?: string
          is_acknowledged?: boolean
          is_cancelled?: boolean
          kind?: string
          note?: string | null
          savings_account_id?: string | null
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      recurring_plans: {
        Row: { category_id: string | null; created_at: string; id: string; is_active: boolean; monthly_amount: number; name: string; note: string | null; start_date: string; total_amount: number | null; total_months: number | null; updated_at: string; user_id: string }
        Insert: { category_id?: string | null; created_at?: string; id?: string; is_active?: boolean; monthly_amount: number; name: string; note?: string | null; start_date: string; total_amount?: number | null; total_months?: number | null; updated_at?: string; user_id: string }
        Update: { category_id?: string | null; created_at?: string; id?: string; is_active?: boolean; monthly_amount?: number; name?: string; note?: string | null; start_date?: string; total_amount?: number | null; total_months?: number | null; updated_at?: string; user_id?: string }
        Relationships: []
      }
      recurring_plan_shares: {
        Row: { contact_id: string; id: string; monthly_share: number; plan_id: string; user_id: string }
        Insert: { contact_id: string; id?: string; monthly_share: number; plan_id: string; user_id: string }
        Update: { contact_id?: string; id?: string; monthly_share?: number; plan_id?: string; user_id?: string }
        Relationships: []
      }
      recurring_plan_payments: {
        Row: { amount: number; created_at: string; id: string; period: string; plan_id: string; transaction_id: string; user_id: string }
        Insert: { amount: number; created_at?: string; id?: string; period: string; plan_id: string; transaction_id: string; user_id: string }
        Update: { amount?: number; created_at?: string; id?: string; period?: string; plan_id?: string; transaction_id?: string; user_id?: string }
        Relationships: []
      }
      savings_accounts: {
        Row: { created_at: string; id: string; is_archived: boolean; name: string; note: string | null; updated_at: string; user_id: string }
        Insert: { created_at?: string; id?: string; is_archived?: boolean; name: string; note?: string | null; updated_at?: string; user_id: string }
        Update: { created_at?: string; id?: string; is_archived?: boolean; name?: string; note?: string | null; updated_at?: string; user_id?: string }
        Relationships: []
      }
      savings_balances: {
        Row: { account_id: string; as_of: string; balance: number; created_at: string; id: string; user_id: string }
        Insert: { account_id: string; as_of: string; balance: number; created_at?: string; id?: string; user_id: string }
        Update: { account_id?: string; as_of?: string; balance?: number; created_at?: string; id?: string; user_id?: string }
        Relationships: []
      }
    }
    Views: {
      savings_account_summaries: {
        Row: {
          created_at: string | null
          deposited: number | null
          estimated_balance: number | null
          id: string | null
          is_archived: boolean | null
          name: string | null
          note: string | null
          snapshot_balance: number | null
          snapshot_date: string | null
          user_id: string | null
          withdrawn: number | null
        }
        Relationships: []
      }
      transaction_list: {
        Row: {
          amount: number | null
          balance: number | null
          category_id: string | null
          created_at: string | null
          description: string | null
          contact_id: string | null
          contact_name: string | null
          merchant_name: string | null
          has_pass_through: boolean | null
          has_transfer: boolean | null
          is_fully_reimbursed: boolean | null
          id: string | null
          import_id: string | null
          merchant_id: string | null
          note: string | null
          transaction_date: string | null
          transaction_time: string | null
          transaction_type: string | null
          updated_at: string | null
          user_id: string | null
        }
        Relationships: []
      }
      merchant_summaries: {
        Row: {
          auto_categorize: boolean | null
          category_id: string | null
          contact_id: string | null
          created_at: string | null
          id: string | null
          is_hidden: boolean | null
          last_transaction_date: string | null
          merchant_name: string | null
          normalized_name: string | null
          representative_description: string | null
          transaction_count: number | null
          transaction_type: string | null
          treatment_id: string | null
          updated_at: string | null
          user_id: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "merchants_category_fkey"
            columns: ["category_id", "user_id", "transaction_type"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id", "user_id", "type"]
          },
        ]
      }
      contact_balances: {
        Row: {
          contact_id: string | null
          expense_count: number | null
          outstanding: number | null
          total_owed: number | null
          total_paid: number | null
          user_id: string | null
        }
        Relationships: []
      }
      expense_split_balances: {
        Row: {
          contact_id: string | null
          is_owner: boolean | null
          paid_amount: number | null
          participant_name_snapshot: string | null
          remaining_amount: number | null
          share_amount: number | null
          shared_expense_id: string | null
          split_id: string | null
          status: string | null
          user_id: string | null
        }
        Relationships: []
      }
      shared_expense_summaries: {
        Row: {
          created_at: string | null
          expense_date: string | null
          external_total: number | null
          id: string | null
          note: string | null
          outstanding: number | null
          participant_count: number | null
          personal_share: number | null
          repaid_total: number | null
          split_method: string | null
          status: string | null
          title: string | null
          total_amount: number | null
          transaction_id: string | null
          updated_at: string | null
          user_id: string | null
        }
        Relationships: []
      }
      transaction_report: {
        Row: {
          amount: number | null
          category_id: string | null
          gross_amount: number | null
          id: string | null
          is_allocation: boolean | null
          personal_amount: number | null
          reimbursed_amount: number | null
          transaction_date: string | null
          transaction_type: string | null
          user_id: string | null
        }
        Relationships: []
      }
      treatment_allocation_report: {
        Row: {
          amount: number | null
          id: string | null
          transaction_date: string | null
          transaction_id: string | null
          transaction_type: string | null
          treatment_id: string | null
          treatment_kind: string | null
          user_id: string | null
        }
        Relationships: []
      }
      treatment_summaries: {
        Row: {
          allocation_count: number | null
          contact_id: string | null
          contact_name: string | null
          created_at: string | null
          excess_amount: number | null
          expected_amount: number | null
          held_amount: number | null
          id: string | null
          is_acknowledged: boolean | null
          is_cancelled: boolean | null
          kind: string | null
          note: string | null
          paid_total: number | null
          received_total: number | null
          remaining_balance: number | null
          settled_amount: number | null
          status: string | null
          title: string | null
          unreimbursed_amount: number | null
          updated_at: string | null
          user_id: string | null
        }
        Relationships: []
      }
    }
    Functions: {
      shared_committed: {
        Args: { p_transaction_id: string }
        Returns: number
      }
      set_transaction_allocations: {
        Args: { p_allocations: Json; p_transaction_id: string }
        Returns: undefined
      }
      set_treatment_cancelled: {
        Args: { p_cancelled: boolean; p_treatment_id: string }
        Returns: undefined
      }
      delete_shared_expense: {
        Args: { p_shared_expense_id: string }
        Returns: undefined
      }
      import_statement: {
        Args: { p_import: Json; p_transactions: Json }
        Returns: string
      }
      merchant_key: { Args: { p_description: string }; Returns: string }
      apply_merchant_treatments: {
        Args: { p_import_id?: string; p_merchant_id?: string }
        Returns: number
      }
      set_merchant_treatment: {
        Args: { p_apply_to_existing?: boolean; p_merchant_id: string; p_treatment_id: string }
        Returns: number
      }
      add_manual_transaction: {
        Args: { p_amount: number; p_category: string; p_date: string; p_description: string; p_time: string; p_type: string }
        Returns: string
      }
      link_contact_account: {
        Args: { p_contact_id: string; p_description: string; p_type: string }
        Returns: string
      }
      link_plan_payment: {
        Args: { p_amount: number; p_period: string; p_plan: string; p_transaction: string }
        Returns: string
      }
      refresh_merchants: { Args: { p_import_id?: string }; Returns: number }
      save_recurring_plan: {
        Args: {
          p_active: boolean
          p_category_id: string
          p_id: string
          p_months: number
          p_monthly: number
          p_name: string
          p_note: string
          p_shares: Json
          p_start: string
          p_total: number
        }
        Returns: string
      }
      save_shared_expense: {
        Args: {
          p_note: string
          p_participants: Json
          p_split_method: string
          p_title: string
          p_total?: number
          p_transaction_id: string
        }
        Returns: string
      }
      update_merchant_category: {
        Args: {
          p_apply_to_transactions?: boolean
          p_category_id: string
          p_merchant_id: string
        }
        Returns: number
      }
    }
    Enums: {
      [_ in never]: never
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
    Enums: {},
  },
} as const
