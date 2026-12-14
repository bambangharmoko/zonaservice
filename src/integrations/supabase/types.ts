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
    PostgrestVersion: "14.4"
  }
  public: {
    Tables: {
      customer_push_tokens: {
        Row: {
          created_at: string
          fcm_token: string
          id: string
          is_active: boolean
          ticket_number: string
          updated_at: string
          user_agent: string | null
        }
        Insert: {
          created_at?: string
          fcm_token: string
          id?: string
          is_active?: boolean
          ticket_number: string
          updated_at?: string
          user_agent?: string | null
        }
        Update: {
          created_at?: string
          fcm_token?: string
          id?: string
          is_active?: boolean
          ticket_number?: string
          updated_at?: string
          user_agent?: string | null
        }
        Relationships: []
      }
      finance_delivery_orders: {
        Row: {
          author_name: string | null
          contact_person: string | null
          contact_phone: string | null
          courier_name: string | null
          created_at: string
          created_by: string | null
          delivery_address: string | null
          delivery_category: string | null
          delivery_date: string
          delivery_number: string
          id: string
          invoice_id: string | null
          invoice_number: string | null
          items: Json
          notes: string | null
          quotation_id: string | null
          quotation_number: string | null
          recipient_company: string | null
          recipient_name: string
          source_number: string
          source_type: string
          updated_at: string
        }
        Insert: {
          author_name?: string | null
          contact_person?: string | null
          contact_phone?: string | null
          courier_name?: string | null
          created_at?: string
          created_by?: string | null
          delivery_address?: string | null
          delivery_category?: string | null
          delivery_date?: string
          delivery_number: string
          id?: string
          invoice_id?: string | null
          invoice_number?: string | null
          items?: Json
          notes?: string | null
          quotation_id?: string | null
          quotation_number?: string | null
          recipient_company?: string | null
          recipient_name: string
          source_number: string
          source_type?: string
          updated_at?: string
        }
        Update: {
          author_name?: string | null
          contact_person?: string | null
          contact_phone?: string | null
          courier_name?: string | null
          created_at?: string
          created_by?: string | null
          delivery_address?: string | null
          delivery_category?: string | null
          delivery_date?: string
          delivery_number?: string
          id?: string
          invoice_id?: string | null
          invoice_number?: string | null
          items?: Json
          notes?: string | null
          quotation_id?: string | null
          quotation_number?: string | null
          recipient_company?: string | null
          recipient_name?: string
          source_number?: string
          source_type?: string
          updated_at?: string
        }
        Relationships: []
      }
      finance_expenses: {
        Row: {
          amount: number
          category: string
          created_at: string
          created_by: string | null
          date: string
          id: string
          notes: string | null
          title: string
          updated_at: string
        }
        Insert: {
          amount?: number
          category?: string
          created_at?: string
          created_by?: string | null
          date?: string
          id?: string
          notes?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          amount?: number
          category?: string
          created_at?: string
          created_by?: string | null
          date?: string
          id?: string
          notes?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      finance_invoice_items: {
        Row: {
          created_at: string
          id: string
          invoice_id: string
          product_id: string | null
          product_name: string
          purchase_price: number
          quantity: number
          selling_price: number
          serial_number: string | null
          sku: string | null
          subtotal: number
          unit: string | null
        }
        Insert: {
          created_at?: string
          id?: string
          invoice_id: string
          product_id?: string | null
          product_name: string
          purchase_price?: number
          quantity?: number
          selling_price?: number
          serial_number?: string | null
          sku?: string | null
          subtotal?: number
          unit?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          invoice_id?: string
          product_id?: string | null
          product_name?: string
          purchase_price?: number
          quantity?: number
          selling_price?: number
          serial_number?: string | null
          sku?: string | null
          subtotal?: number
          unit?: string | null
        }
        Relationships: []
      }
      finance_invoices: {
        Row: {
          amount_paid: number
          author_name: string | null
          change_amount: number
          created_at: string
          created_by: string | null
          customer_address: string | null
          customer_company: string | null
          customer_id: string | null
          customer_name: string
          customer_phone: string | null
          date: string
          device_info: string | null
          discount_type: string
          discount_value: number
          document_category: string
          document_format: string
          grand_total: number
          id: string
          invoice_number: string
          invoice_type: string
          is_tax_active: boolean
          notes: string | null
          payment_method: string
          quotation_id: string | null
          quotation_number: string | null
          status: string
          subtotal: number
          tax_amount: number | null
          tax_operation: string | null
          tax_rate: number | null
          tax_type: string | null
          ticket_id: string | null
          ticket_number: string | null
          total_discount: number
          total_hpp: number
          updated_at: string
          void_at: string | null
          void_by: string | null
          void_reason: string | null
          warranty_duration: number | null
          warranty_end_date: string | null
          warranty_notes: string | null
          warranty_start_date: string | null
        }
        Insert: {
          amount_paid?: number
          author_name?: string | null
          change_amount?: number
          created_at?: string
          created_by?: string | null
          customer_address?: string | null
          customer_company?: string | null
          customer_id?: string | null
          customer_name?: string
          customer_phone?: string | null
          date?: string
          device_info?: string | null
          discount_type?: string
          discount_value?: number
          document_category?: string
          document_format?: string
          grand_total?: number
          id?: string
          invoice_number: string
          invoice_type?: string
          is_tax_active?: boolean
          notes?: string | null
          payment_method?: string
          quotation_id?: string | null
          quotation_number?: string | null
          status?: string
          subtotal?: number
          tax_amount?: number | null
          tax_operation?: string | null
          tax_rate?: number | null
          tax_type?: string | null
          ticket_id?: string | null
          ticket_number?: string | null
          total_discount?: number
          total_hpp?: number
          updated_at?: string
          void_at?: string | null
          void_by?: string | null
          void_reason?: string | null
          warranty_duration?: number | null
          warranty_end_date?: string | null
          warranty_notes?: string | null
          warranty_start_date?: string | null
        }
        Update: {
          amount_paid?: number
          author_name?: string | null
          change_amount?: number
          created_at?: string
          created_by?: string | null
          customer_address?: string | null
          customer_company?: string | null
          customer_id?: string | null
          customer_name?: string
          customer_phone?: string | null
          date?: string
          device_info?: string | null
          discount_type?: string
          discount_value?: number
          document_category?: string
          document_format?: string
          grand_total?: number
          id?: string
          invoice_number?: string
          invoice_type?: string
          is_tax_active?: boolean
          notes?: string | null
          payment_method?: string
          quotation_id?: string | null
          quotation_number?: string | null
          status?: string
          subtotal?: number
          tax_amount?: number | null
          tax_operation?: string | null
          tax_rate?: number | null
          tax_type?: string | null
          ticket_id?: string | null
          ticket_number?: string | null
          total_discount?: number
          total_hpp?: number
          updated_at?: string
          void_at?: string | null
          void_by?: string | null
          void_reason?: string | null
          warranty_duration?: number | null
          warranty_end_date?: string | null
          warranty_notes?: string | null
          warranty_start_date?: string | null
        }
        Relationships: []
      }
      finance_products: {
        Row: {
          category: string
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          is_service: boolean
          min_stock: number
          name: string
          purchase_price: number
          selling_price: number
          sku: string | null
          stock: number
          unit: string
          updated_at: string
        }
        Insert: {
          category?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          is_service?: boolean
          min_stock?: number
          name: string
          purchase_price?: number
          selling_price?: number
          sku?: string | null
          stock?: number
          unit?: string
          updated_at?: string
        }
        Update: {
          category?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          is_service?: boolean
          min_stock?: number
          name?: string
          purchase_price?: number
          selling_price?: number
          sku?: string | null
          stock?: number
          unit?: string
          updated_at?: string
        }
        Relationships: []
      }
      finance_quotation_items: {
        Row: {
          created_at: string
          description: string
          id: string
          is_sparepart: boolean | null
          item_discount: number
          product_id: string | null
          quantity: number
          status: string
          stock_deducted: boolean
          subtotal: number
          unit: string
          unit_price: number
          quotation_id: string
        }
        Insert: {
          created_at?: string
          description: string
          id?: string
          is_sparepart?: boolean | null
          item_discount?: number
          product_id?: string | null
          quantity?: number
          status?: string
          stock_deducted?: boolean
          subtotal?: number
          unit?: string
          unit_price?: number
          quotation_id: string
        }
        Update: {
          created_at?: string
          description?: string
          id?: string
          is_sparepart?: boolean | null
          item_discount?: number
          product_id?: string | null
          quantity?: number
          status?: string
          stock_deducted?: boolean
          subtotal?: number
          unit?: string
          unit_price?: number
          quotation_id?: string
        }
        Relationships: []
      }
      finance_quotations: {
        Row: {
          accessories: string | null
          approval_source: string | null
          approved_at: string | null
          created_at: string
          created_by: string | null
          customer_company: string | null
          customer_email: string | null
          customer_id: string | null
          customer_name: string
          customer_phone: string | null
          damage_description: string | null
          date: string
          device_info: string | null
          digital_signature_url: string | null
          discount_type: string
          discount_value: number
          grand_total: number
          id: string
          invoice_id: string | null
          invoice_number: string | null
          invoiced_at: string | null
          is_converted: boolean
          is_invoiced: boolean
          is_tax_active: boolean
          notes: string | null
          quotation_number: string
          quotation_type: string
          rejected_at: string | null
          serial_number: string | null
          signer_name: string | null
          status: string
          subtotal: number
          tax_amount: number | null
          tax_operation: string | null
          tax_rate: number | null
          tax_type: string | null
          technician_diagnosis: string | null
          ticket_id: string | null
          ticket_number: string | null
          total_discount: number
          updated_at: string
          valid_until: string
        }
        Insert: {
          accessories?: string | null
          approval_source?: string | null
          approved_at?: string | null
          created_at?: string
          created_by?: string | null
          customer_company?: string | null
          customer_email?: string | null
          customer_id?: string | null
          customer_name: string
          customer_phone?: string | null
          damage_description?: string | null
          date?: string
          device_info?: string | null
          digital_signature_url?: string | null
          discount_type?: string
          discount_value?: number
          grand_total?: number
          id?: string
          invoice_id?: string | null
          invoice_number?: string | null
          invoiced_at?: string | null
          is_converted?: boolean
          is_invoiced?: boolean
          is_tax_active?: boolean
          notes?: string | null
          quotation_number: string
          quotation_type?: string
          rejected_at?: string | null
          serial_number?: string | null
          signer_name?: string | null
          status?: string
          subtotal?: number
          tax_amount?: number | null
          tax_operation?: string | null
          tax_rate?: number | null
          tax_type?: string | null
          technician_diagnosis?: string | null
          ticket_id?: string | null
          ticket_number?: string | null
          total_discount?: number
          updated_at?: string
          valid_until: string
        }
        Update: {
          accessories?: string | null
          approval_source?: string | null
          approved_at?: string | null
          created_at?: string
          created_by?: string | null
          customer_company?: string | null
          customer_email?: string | null
          customer_id?: string | null
          customer_name?: string
          customer_phone?: string | null
          damage_description?: string | null
          date?: string
          device_info?: string | null
          digital_signature_url?: string | null
          discount_type?: string
          discount_value?: number
          grand_total?: number
          id?: string
          invoice_id?: string | null
          invoice_number?: string | null
          invoiced_at?: string | null
          is_converted?: boolean
          is_invoiced?: boolean
          is_tax_active?: boolean
          notes?: string | null
          quotation_number?: string
          quotation_type?: string
          rejected_at?: string | null
          serial_number?: string | null
          signer_name?: string | null
          status?: string
          subtotal?: number
          tax_amount?: number | null
          tax_operation?: string | null
          tax_rate?: number | null
          tax_type?: string | null
          technician_diagnosis?: string | null
          ticket_id?: string | null
          ticket_number?: string | null
          total_discount?: number
          updated_at?: string
          valid_until?: string
        }
        Relationships: []
      }
      finance_settings: {
        Row: {
          bank_account_holder: string
          bank_account_number: string
          bank_name: string
          digital_signature_url: string | null
          id: string
          signer_name: string
          signer_title: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          bank_account_holder?: string
          bank_account_number?: string
          bank_name?: string
          digital_signature_url?: string | null
          id?: string
          signer_name?: string
          signer_title?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          bank_account_holder?: string
          bank_account_number?: string
          bank_name?: string
          digital_signature_url?: string | null
          id?: string
          signer_name?: string
          signer_title?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      finance_stock_logs: {
        Row: {
          created_at: string
          created_by: string | null
          current_stock: number
          id: string
          notes: string | null
          product_id: string
          quantity: number
          reference_id: string | null
          type: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          current_stock: number
          id?: string
          notes?: string | null
          product_id: string
          quantity: number
          reference_id?: string | null
          type: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          current_stock?: number
          id?: string
          notes?: string | null
          product_id?: string
          quantity?: number
          reference_id?: string | null
          type?: string
        }
        Relationships: []
      }
      internal_notes: {
        Row: {
          content: string
          created_at: string
          id: string
          is_read_by: string[] | null
          order_id: string
          updated_at: string
          user_id: string
        }
        Insert: {
          content: string
          created_at?: string
          id?: string
          is_read_by?: string[] | null
          order_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          is_read_by?: string[] | null
          order_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "internal_notes_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "service_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          created_at: string
          id: string
          is_read: boolean
          message: string
          order_id: string | null
          target_url: string | null
          title: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          is_read?: boolean
          message: string
          order_id?: string | null
          target_url?: string | null
          title: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          is_read?: boolean
          message?: string
          order_id?: string | null
          target_url?: string | null
          title?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "service_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      otp_verifications: {
        Row: {
          attempts: number
          code_hash: string
          created_at: string
          email: string
          expires_at: string
          id: string
          purpose: string
          target_email: string
          verified_at: string | null
        }
        Insert: {
          attempts?: number
          code_hash: string
          created_at?: string
          email: string
          expires_at: string
          id?: string
          purpose: string
          target_email?: string
          verified_at?: string | null
        }
        Update: {
          attempts?: number
          code_hash?: string
          created_at?: string
          email?: string
          expires_at?: string
          id?: string
          purpose?: string
          target_email?: string
          verified_at?: string | null
        }
        Relationships: []
      }
      profiles: {
        Row: {
          created_at: string
          email: string
          full_name: string
          id: string
          is_approved: boolean | null
          requested_role: Database["public"]["Enums"]["app_role"]
          updated_at: string
          username: string | null
        }
        Insert: {
          created_at?: string
          email: string
          full_name: string
          id: string
          is_approved?: boolean | null
          requested_role?: Database["public"]["Enums"]["app_role"]
          updated_at?: string
          username?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          full_name?: string
          id?: string
          is_approved?: boolean | null
          requested_role?: Database["public"]["Enums"]["app_role"]
          updated_at?: string
          username?: string | null
        }
        Relationships: []
      }
      public_ads: {
        Row: {
          click_count: number
          created_at: string
          created_by: string | null
          end_date: string | null
          id: string
          image_url: string
          is_active: boolean
          start_date: string | null
          storage_path: string
          target_url: string | null
          title: string
          updated_at: string
          view_count: number
        }
        Insert: {
          click_count?: number
          created_at?: string
          created_by?: string | null
          end_date?: string | null
          id?: string
          image_url: string
          is_active?: boolean
          start_date?: string | null
          storage_path?: string
          target_url?: string | null
          title: string
          updated_at?: string
          view_count?: number
        }
        Update: {
          click_count?: number
          created_at?: string
          created_by?: string | null
          end_date?: string | null
          id?: string
          image_url?: string
          is_active?: boolean
          start_date?: string | null
          storage_path?: string
          target_url?: string | null
          title?: string
          updated_at?: string
          view_count?: number
        }
        Relationships: []
      }
      saved_customers: {
        Row: {
          created_at: string
          created_by: string
          customer_address: string | null
          customer_email: string | null
          customer_name: string
          customer_phone: string
          id: string
          nama_perusahaan: string | null
        }
        Insert: {
          created_at?: string
          created_by: string
          customer_address?: string | null
          customer_email?: string | null
          customer_name: string
          customer_phone: string
          id?: string
          nama_perusahaan?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string
          customer_address?: string | null
          customer_email?: string | null
          customer_name?: string
          customer_phone?: string
          id?: string
          nama_perusahaan?: string | null
        }
        Relationships: []
      }
      service_orders: {
        Row: {
          approval_decided_at: string | null
          approval_status: string | null
          approval_token: string | null
          approval_token_created_at: string | null
          assigned_technician: string | null
          created_at: string
          created_by: string
          customer_email: string | null
          customer_name: string
          customer_phone: string
          damage_description: string | null
          deleted_at: string | null
          device_brand: string
          device_model: string
          device_password: string | null
          device_type: string
          edited_at: string | null
          edited_by: string | null
          estimated_cost: number | null
          final_cost: number | null
          id: string
          invoice_items: Json | null
          is_locked: boolean
          is_picked_up: boolean
          notes: string | null
          serial_number: string | null
          service_type: string
          show_acc_popup: boolean
          status: Database["public"]["Enums"]["service_status"]
          ticket_number: string
          unit_accessories: string | null
          unit_checks: Json | null
          unit_condition: string
          update_delay_reason: string | null
          updated_at: string
          warranty_duration: number | null
          warranty_expiry: string | null
          warranty_linked_ticket_id: string | null
          warranty_notes: string | null
          warranty_unit: string | null
          warranty_updated_at: string | null
          warranty_updated_by: string | null
        }
        Insert: {
          approval_decided_at?: string | null
          approval_status?: string | null
          approval_token?: string | null
          approval_token_created_at?: string | null
          assigned_technician?: string | null
          created_at?: string
          created_by: string
          customer_email?: string | null
          customer_name: string
          customer_phone: string
          damage_description?: string | null
          deleted_at?: string | null
          device_brand: string
          device_model: string
          device_password?: string | null
          device_type: string
          edited_at?: string | null
          edited_by?: string | null
          estimated_cost?: number | null
          final_cost?: number | null
          id?: string
          invoice_items?: Json | null
          is_locked?: boolean
          is_picked_up?: boolean
          notes?: string | null
          serial_number?: string | null
          service_type: string
          show_acc_popup?: boolean
          status?: Database["public"]["Enums"]["service_status"]
          ticket_number: string
          unit_accessories?: string | null
          unit_checks?: Json | null
          unit_condition: string
          update_delay_reason?: string | null
          updated_at?: string
          warranty_duration?: number | null
          warranty_expiry?: string | null
          warranty_linked_ticket_id?: string | null
          warranty_notes?: string | null
          warranty_unit?: string | null
          warranty_updated_at?: string | null
          warranty_updated_by?: string | null
        }
        Update: {
          approval_decided_at?: string | null
          approval_status?: string | null
          approval_token?: string | null
          approval_token_created_at?: string | null
          assigned_technician?: string | null
          created_at?: string
          created_by?: string
          customer_email?: string | null
          customer_name?: string
          customer_phone?: string
          damage_description?: string | null
          deleted_at?: string | null
          device_brand?: string
          device_model?: string
          device_password?: string | null
          device_type?: string
          edited_at?: string | null
          edited_by?: string | null
          estimated_cost?: number | null
          final_cost?: number | null
          id?: string
          invoice_items?: Json | null
          is_locked?: boolean
          is_picked_up?: boolean
          notes?: string | null
          serial_number?: string | null
          service_type?: string
          show_acc_popup?: boolean
          status?: Database["public"]["Enums"]["service_status"]
          ticket_number?: string
          unit_accessories?: string | null
          unit_checks?: Json | null
          unit_condition?: string
          update_delay_reason?: string | null
          updated_at?: string
          warranty_duration?: number | null
          warranty_expiry?: string | null
          warranty_linked_ticket_id?: string | null
          warranty_notes?: string | null
          warranty_unit?: string | null
          warranty_updated_at?: string | null
          warranty_updated_by?: string | null
        }
        Relationships: []
      }
      service_photos: {
        Row: {
          created_at: string
          id: string
          label: string
          order_id: string
          photo_url: string
        }
        Insert: {
          created_at?: string
          id?: string
          label: string
          order_id: string
          photo_url: string
        }
        Update: {
          created_at?: string
          id?: string
          label?: string
          order_id?: string
          photo_url?: string
        }
        Relationships: [
          {
            foreignKeyName: "service_photos_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "service_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      service_updates: {
        Row: {
          cancel_type: string | null
          created_at: string
          description: string | null
          id: string
          order_id: string
          status: Database["public"]["Enums"]["service_status"]
          updated_by: string
        }
        Insert: {
          cancel_type?: string | null
          created_at?: string
          description?: string | null
          id?: string
          order_id: string
          status: Database["public"]["Enums"]["service_status"]
          updated_by: string
        }
        Update: {
          cancel_type?: string | null
          created_at?: string
          description?: string | null
          id?: string
          order_id?: string
          status?: Database["public"]["Enums"]["service_status"]
          updated_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "service_updates_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "service_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_push_tokens: {
        Row: {
          active_role: string | null
          created_at: string
          fcm_token: string
          id: string
          is_active: boolean
          last_seen_at: string
          updated_at: string
          user_agent: string | null
          user_id: string
        }
        Insert: {
          active_role?: string | null
          created_at?: string
          fcm_token: string
          id?: string
          is_active?: boolean
          last_seen_at?: string
          updated_at?: string
          user_agent?: string | null
          user_id: string
        }
        Update: {
          active_role?: string | null
          created_at?: string
          fcm_token?: string
          id?: string
          is_active?: boolean
          last_seen_at?: string
          updated_at?: string
          user_agent?: string | null
          user_id?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      get_public_order_by_ticket: {
        Args: { _ticket: string }
        Returns: {
          created_at: string
          customer_name: string
          device_brand: string
          device_model: string
          device_type: string
          final_cost: number
          id: string
          invoice_items: Json
          notes: string
          service_type: string
          status: Database["public"]["Enums"]["service_status"]
          ticket_number: string
          unit_checks: Json
          unit_condition: string
          warranty_duration: number | null
          warranty_expiry: string | null
          warranty_notes: string | null
          warranty_unit: string | null
        }[]
      }
      get_public_orders_by_phone: {
        Args: { _phone: string }
        Returns: {
          created_at: string
          customer_name: string
          device_brand: string
          device_model: string
          device_type: string
          id: string
          service_type: string
          status: string
          ticket_number: string
        }[]
      }
      get_public_photos_by_ticket: {
        Args: { _ticket: string }
        Returns: {
          label: string
          photo_url: string
        }[]
      }
      get_public_updates_by_ticket: {
        Args: { _ticket: string }
        Returns: {
          cancel_type: string
          created_at: string
          description: string
          status: string
        }[]
      }
      get_staff_identities: {
        Args: { _user_ids: string[] }
        Returns: {
          full_name: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
          username: string
        }[]
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      increment_public_ad_metric: {
        Args: {
          _ad_id: string
          _metric: string
        }
        Returns: undefined
      }
      hash_otp: { Args: { _code: string }; Returns: string }
      is_approved: { Args: { _user_id: string }; Returns: boolean }
      is_staff: { Args: { _user_id: string }; Returns: boolean }
      lookup_login_email: { Args: { _identifier: string }; Returns: string }
      owner_promote_user_role: {
        Args: {
          _approve?: boolean
          _new_role: Database["public"]["Enums"]["app_role"]
          _target_user_id: string
        }
        Returns: Json
      }
      search_customers: {
        Args: { p_limit?: number; p_query: string }
        Returns: Database["public"]["Tables"]["saved_customers"]["Row"][]
      }
      submit_customer_ticket_decision: {
        Args: {
          _decision: string
          _reason?: string | null
          _ticket: string
          _token: string
        }
        Returns: Json
      }
      update_closed_ticket_warranty: {
        Args: {
          _order_id: string
          _reason?: string | null
          _warranty_days: number
          _warranty_notes?: string | null
        }
        Returns: Json
      }
      upsert_saved_customer: {
        Args: {
          p_created_by?: string | null
          p_customer_address?: string | null
          p_customer_email?: string | null
          p_customer_name: string
          p_customer_phone: string
          p_nama_perusahaan?: string | null
        }
        Returns: Database["public"]["Tables"]["saved_customers"]["Row"]
      }
      verify_customer_approval_token: {
        Args: { _ticket: string; _token: string }
        Returns: Json
      }
    }
    Enums: {
      app_role:
        | "owner"
        | "admin"
        | "technician"
        | "finance"
        | "pending"
      service_status:
        | "Diterima"
        | "Diagnosa"
        | "Menunggu Persetujuan Pelanggan"
        | "Disetujui Pelanggan"
        | "Menunggu Sparepart"
        | "Perbaikan"
        | "Selesai"
        | "Siap diAmbil"
        | "Close"
        | "Cancelled"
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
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
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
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
      app_role: ["owner", "admin", "technician", "finance", "pending"],
      service_status: [
        "Diterima",
        "Diagnosa",
        "Menunggu Persetujuan Pelanggan",
        "Disetujui Pelanggan",
        "Menunggu Sparepart",
        "Perbaikan",
        "Selesai",
        "Siap diAmbil",
        "Close",
        "Cancelled",
      ],
    },
  },
} as const
