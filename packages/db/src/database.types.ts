
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "areas": {
                  Row: {
                    "created_at": string,"id": string,"is_active": boolean,"location_id": string,"name": string,"org_id": string,"sort_order": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"is_active"?: boolean,"location_id": string,"name": string,"org_id": string,"sort_order": number,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"is_active"?: boolean,"location_id"?: string,"name"?: string,"org_id"?: string,"sort_order"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "areas_location_fkey"
      columns: ["org_id","location_id"]
isOneToOne: false
      referencedRelation: "location_menu_items"
      referencedColumns: ["org_id","location_id"]
    },{
      foreignKeyName: "areas_location_fkey"
      columns: ["org_id","location_id"]
isOneToOne: false
      referencedRelation: "location_menu_variants"
      referencedColumns: ["org_id","location_id"]
    },{
      foreignKeyName: "areas_location_fkey"
      columns: ["org_id","location_id"]
isOneToOne: false
      referencedRelation: "locations"
      referencedColumns: ["org_id","id"]
    }
                  ]
                },"audit_logs": {
                  Row: {
                    "action": string,"actor_id": string | null,"created_at": string,"entity_id": string | null,"entity_type": string | null,"id": string,"metadata": NonNullable<Json>,"org_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_id"?: string | null,"created_at"?: string,"entity_id"?: string | null,"entity_type"?: string | null,"id"?: string,"metadata"?: NonNullable<Json>,"org_id"?: string | null
                  }
                  Update: {
                    "action"?: string,"actor_id"?: string | null,"created_at"?: string,"entity_id"?: string | null,"entity_type"?: string | null,"id"?: string,"metadata"?: NonNullable<Json>,"org_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "audit_logs_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"bill_items": {
                  Row: {
                    "bill_discount": number,"bill_id": string,"discount": number,"gross": number,"id": string,"item_name": string,"location_id": string,"modifiers": NonNullable<Json>,"net": number,"order_id": string,"order_item_id": string,"org_id": string,"quantity": number,"sort_order": number,"tax_bps": number,"unit_price": number,"variant_name": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "bill_discount": number,"bill_id": string,"discount": number,"gross": number,"id"?: string,"item_name": string,"location_id": string,"modifiers": NonNullable<Json>,"net": number,"order_id": string,"order_item_id": string,"org_id": string,"quantity": number,"sort_order": number,"tax_bps": number,"unit_price": number,"variant_name"?: string | null
                  }
                  Update: {
                    "bill_discount"?: number,"bill_id"?: string,"discount"?: number,"gross"?: number,"id"?: string,"item_name"?: string,"location_id"?: string,"modifiers"?: NonNullable<Json>,"net"?: number,"order_id"?: string,"order_item_id"?: string,"org_id"?: string,"quantity"?: number,"sort_order"?: number,"tax_bps"?: number,"unit_price"?: number,"variant_name"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "bill_items_bill_fkey"
      columns: ["org_id","location_id","bill_id"]
isOneToOne: false
      referencedRelation: "bills"
      referencedColumns: ["org_id","location_id","id"]
    },{
      foreignKeyName: "bill_items_bill_order_fkey"
      columns: ["bill_id","order_id"]
isOneToOne: false
      referencedRelation: "bill_orders"
      referencedColumns: ["bill_id","order_id"]
    },{
      foreignKeyName: "bill_items_order_item_fkey"
      columns: ["org_id","location_id","order_item_id"]
isOneToOne: false
      referencedRelation: "order_items"
      referencedColumns: ["org_id","location_id","id"]
    },{
      foreignKeyName: "bill_items_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"bill_orders": {
                  Row: {
                    "bill_id": string,"location_id": string,"order_id": string,"org_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "bill_id": string,"location_id": string,"order_id": string,"org_id": string
                  }
                  Update: {
                    "bill_id"?: string,"location_id"?: string,"order_id"?: string,"org_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "bill_orders_bill_fkey"
      columns: ["org_id","location_id","bill_id"]
isOneToOne: false
      referencedRelation: "bills"
      referencedColumns: ["org_id","location_id","id"]
    },{
      foreignKeyName: "bill_orders_order_fkey"
      columns: ["org_id","location_id","order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["org_id","location_id","id"]
    },{
      foreignKeyName: "bill_orders_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"bills": {
                  Row: {
                    "bill_discount": number,"cancel_reason": string | null,"cancelled_at": string | null,"cancelled_by": string | null,"created_at": string,"created_by": string | null,"id": string,"item_discount": number,"location_id": string,"org_id": string,"service_charge": number,"service_charge_bps": number,"status": string,"subtotal": number,"tax": number,"tax_inclusive": boolean,"tax_on_service": boolean,"taxes": NonNullable<Json>,"total": number,"updated_at": string,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "bill_discount": number,"cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"item_discount": number,"location_id": string,"org_id": string,"service_charge": number,"service_charge_bps": number,"status"?: string,"subtotal": number,"tax": number,"tax_inclusive": boolean,"tax_on_service": boolean,"taxes": NonNullable<Json>,"total": number,"updated_at"?: string,"version"?: number
                  }
                  Update: {
                    "bill_discount"?: number,"cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"item_discount"?: number,"location_id"?: string,"org_id"?: string,"service_charge"?: number,"service_charge_bps"?: number,"status"?: string,"subtotal"?: number,"tax"?: number,"tax_inclusive"?: boolean,"tax_on_service"?: boolean,"taxes"?: NonNullable<Json>,"total"?: number,"updated_at"?: string,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "bills_cancelled_by_fkey"
      columns: ["org_id","cancelled_by"]
isOneToOne: false
      referencedRelation: "organization_members"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "bills_created_by_fkey"
      columns: ["org_id","created_by"]
isOneToOne: false
      referencedRelation: "organization_members"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "bills_location_fkey"
      columns: ["org_id","location_id"]
isOneToOne: false
      referencedRelation: "location_menu_items"
      referencedColumns: ["org_id","location_id"]
    },{
      foreignKeyName: "bills_location_fkey"
      columns: ["org_id","location_id"]
isOneToOne: false
      referencedRelation: "location_menu_variants"
      referencedColumns: ["org_id","location_id"]
    },{
      foreignKeyName: "bills_location_fkey"
      columns: ["org_id","location_id"]
isOneToOne: false
      referencedRelation: "locations"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "bills_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"default_role_permissions": {
                  Row: {
                    "permission_key": string,"role_key": string
                  }
                  ComputedFields: never
                  Insert: {
                    "permission_key": string,"role_key": string
                  }
                  Update: {
                    "permission_key"?: string,"role_key"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "default_role_permissions_permission_key_fkey"
      columns: ["permission_key"]
isOneToOne: false
      referencedRelation: "permissions"
      referencedColumns: ["key"]
    }
                  ]
                },"item_modifier_groups": {
                  Row: {
                    "created_at": string,"group_id": string,"item_id": string,"org_id": string,"sort_order": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"group_id": string,"item_id": string,"org_id": string,"sort_order"?: number
                  }
                  Update: {
                    "created_at"?: string,"group_id"?: string,"item_id"?: string,"org_id"?: string,"sort_order"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "item_modifier_groups_group_fkey"
      columns: ["org_id","group_id"]
isOneToOne: false
      referencedRelation: "modifier_groups"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "item_modifier_groups_item_fkey"
      columns: ["org_id","item_id"]
isOneToOne: false
      referencedRelation: "menu_items"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "item_modifier_groups_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"item_variants": {
                  Row: {
                    "created_at": string,"id": string,"is_default": boolean,"item_id": string,"name": string,"org_id": string,"price": number,"sort_order": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"is_default"?: boolean,"item_id": string,"name": string,"org_id": string,"price": number,"sort_order"?: number,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"is_default"?: boolean,"item_id"?: string,"name"?: string,"org_id"?: string,"price"?: number,"sort_order"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "item_variants_item_fkey"
      columns: ["org_id","item_id"]
isOneToOne: false
      referencedRelation: "menu_items"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "item_variants_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"kitchen_stations": {
                  Row: {
                    "created_at": string,"id": string,"is_active": boolean,"is_default": boolean,"location_id": string,"name": string,"org_id": string,"sort_order": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"is_active"?: boolean,"is_default"?: boolean,"location_id": string,"name": string,"org_id": string,"sort_order": number,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"is_active"?: boolean,"is_default"?: boolean,"location_id"?: string,"name"?: string,"org_id"?: string,"sort_order"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "kitchen_stations_location_fkey"
      columns: ["org_id","location_id"]
isOneToOne: false
      referencedRelation: "location_menu_items"
      referencedColumns: ["org_id","location_id"]
    },{
      foreignKeyName: "kitchen_stations_location_fkey"
      columns: ["org_id","location_id"]
isOneToOne: false
      referencedRelation: "location_menu_variants"
      referencedColumns: ["org_id","location_id"]
    },{
      foreignKeyName: "kitchen_stations_location_fkey"
      columns: ["org_id","location_id"]
isOneToOne: false
      referencedRelation: "locations"
      referencedColumns: ["org_id","id"]
    }
                  ]
                },"location_menu_overrides": {
                  Row: {
                    "created_at": string,"id": string,"is_available": boolean,"item_id": string,"location_id": string,"org_id": string,"price_override": number | null,"sold_out_on": string | null,"updated_at": string,"variant_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"is_available"?: boolean,"item_id": string,"location_id": string,"org_id": string,"price_override"?: number | null,"sold_out_on"?: string | null,"updated_at"?: string,"variant_id"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"is_available"?: boolean,"item_id"?: string,"location_id"?: string,"org_id"?: string,"price_override"?: number | null,"sold_out_on"?: string | null,"updated_at"?: string,"variant_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "location_menu_overrides_item_fkey"
      columns: ["org_id","item_id"]
isOneToOne: false
      referencedRelation: "menu_items"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "location_menu_overrides_location_fkey"
      columns: ["org_id","location_id"]
isOneToOne: false
      referencedRelation: "location_menu_items"
      referencedColumns: ["org_id","location_id"]
    },{
      foreignKeyName: "location_menu_overrides_location_fkey"
      columns: ["org_id","location_id"]
isOneToOne: false
      referencedRelation: "location_menu_variants"
      referencedColumns: ["org_id","location_id"]
    },{
      foreignKeyName: "location_menu_overrides_location_fkey"
      columns: ["org_id","location_id"]
isOneToOne: false
      referencedRelation: "locations"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "location_menu_overrides_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "location_menu_overrides_variant_fkey"
      columns: ["item_id","variant_id"]
isOneToOne: false
      referencedRelation: "item_variants"
      referencedColumns: ["item_id","id"]
    },{
      foreignKeyName: "location_menu_overrides_variant_fkey"
      columns: ["item_id","variant_id"]
isOneToOne: false
      referencedRelation: "location_menu_variants"
      referencedColumns: ["item_id","variant_id"]
    }
                  ]
                },"location_staff": {
                  Row: {
                    "created_at": string,"location_id": string,"member_id": string,"org_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"location_id": string,"member_id": string,"org_id": string
                  }
                  Update: {
                    "created_at"?: string,"location_id"?: string,"member_id"?: string,"org_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "location_staff_location_fkey"
      columns: ["org_id","location_id"]
isOneToOne: false
      referencedRelation: "location_menu_items"
      referencedColumns: ["org_id","location_id"]
    },{
      foreignKeyName: "location_staff_location_fkey"
      columns: ["org_id","location_id"]
isOneToOne: false
      referencedRelation: "location_menu_variants"
      referencedColumns: ["org_id","location_id"]
    },{
      foreignKeyName: "location_staff_location_fkey"
      columns: ["org_id","location_id"]
isOneToOne: false
      referencedRelation: "locations"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "location_staff_member_fkey"
      columns: ["org_id","member_id"]
isOneToOne: false
      referencedRelation: "organization_members"
      referencedColumns: ["org_id","id"]
    }
                  ]
                },"locations": {
                  Row: {
                    "address": string | null,"created_at": string,"currency": string,"id": string,"is_active": boolean,"name": string,"org_id": string,"service_charge_bps": number,"tax_bps": number,"tax_inclusive": boolean,"tax_on_service": boolean,"timezone": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address"?: string | null,"created_at"?: string,"currency"?: string,"id"?: string,"is_active"?: boolean,"name": string,"org_id": string,"service_charge_bps"?: number,"tax_bps"?: number,"tax_inclusive"?: boolean,"tax_on_service"?: boolean,"timezone"?: string,"updated_at"?: string
                  }
                  Update: {
                    "address"?: string | null,"created_at"?: string,"currency"?: string,"id"?: string,"is_active"?: boolean,"name"?: string,"org_id"?: string,"service_charge_bps"?: number,"tax_bps"?: number,"tax_inclusive"?: boolean,"tax_on_service"?: boolean,"timezone"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "locations_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"menu_categories": {
                  Row: {
                    "created_at": string,"description": string | null,"id": string,"is_active": boolean,"name": string,"org_id": string,"sort_order": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"description"?: string | null,"id"?: string,"is_active"?: boolean,"name": string,"org_id": string,"sort_order"?: number,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"description"?: string | null,"id"?: string,"is_active"?: boolean,"name"?: string,"org_id"?: string,"sort_order"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "menu_categories_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"menu_items": {
                  Row: {
                    "archived_at": string | null,"category_id": string,"created_at": string,"description": string | null,"dietary_tags": (string)[],"id": string,"image_path": string | null,"is_published": boolean,"name": string,"org_id": string,"price": number,"sort_order": number,"tax_bps": number | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"category_id": string,"created_at"?: string,"description"?: string | null,"dietary_tags"?: (string)[],"id"?: string,"image_path"?: string | null,"is_published"?: boolean,"name": string,"org_id": string,"price": number,"sort_order"?: number,"tax_bps"?: number | null,"updated_at"?: string
                  }
                  Update: {
                    "archived_at"?: string | null,"category_id"?: string,"created_at"?: string,"description"?: string | null,"dietary_tags"?: (string)[],"id"?: string,"image_path"?: string | null,"is_published"?: boolean,"name"?: string,"org_id"?: string,"price"?: number,"sort_order"?: number,"tax_bps"?: number | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "menu_items_category_fkey"
      columns: ["org_id","category_id"]
isOneToOne: false
      referencedRelation: "menu_categories"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "menu_items_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"modifier_groups": {
                  Row: {
                    "created_at": string,"id": string,"max_select": number,"min_select": number,"name": string,"org_id": string,"sort_order": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"max_select"?: number,"min_select"?: number,"name": string,"org_id": string,"sort_order"?: number,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"max_select"?: number,"min_select"?: number,"name"?: string,"org_id"?: string,"sort_order"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "modifier_groups_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"modifiers": {
                  Row: {
                    "created_at": string,"group_id": string,"id": string,"is_active": boolean,"name": string,"org_id": string,"price_delta": number,"sort_order": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"group_id": string,"id"?: string,"is_active"?: boolean,"name": string,"org_id": string,"price_delta"?: number,"sort_order"?: number,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"group_id"?: string,"id"?: string,"is_active"?: boolean,"name"?: string,"org_id"?: string,"price_delta"?: number,"sort_order"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "modifiers_group_fkey"
      columns: ["org_id","group_id"]
isOneToOne: false
      referencedRelation: "modifier_groups"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "modifiers_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"order_events": {
                  Row: {
                    "actor_id": string | null,"at": string,"from_status": string | null,"id": string,"kind": string,"location_id": string,"order_id": string,"order_item_id": string | null,"org_id": string,"reason": string | null,"to_status": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id"?: string | null,"at"?: string,"from_status"?: string | null,"id"?: string,"kind": string,"location_id": string,"order_id": string,"order_item_id"?: string | null,"org_id": string,"reason"?: string | null,"to_status"?: string | null
                  }
                  Update: {
                    "actor_id"?: string | null,"at"?: string,"from_status"?: string | null,"id"?: string,"kind"?: string,"location_id"?: string,"order_id"?: string,"order_item_id"?: string | null,"org_id"?: string,"reason"?: string | null,"to_status"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "order_events_actor_fkey"
      columns: ["org_id","actor_id"]
isOneToOne: false
      referencedRelation: "organization_members"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "order_events_item_fkey"
      columns: ["org_id","location_id","order_item_id"]
isOneToOne: false
      referencedRelation: "order_items"
      referencedColumns: ["org_id","location_id","id"]
    },{
      foreignKeyName: "order_events_order_fkey"
      columns: ["org_id","location_id","order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["org_id","location_id","id"]
    },{
      foreignKeyName: "order_events_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"order_item_modifiers": {
                  Row: {
                    "created_at": string,"id": string,"location_id": string,"modifier_id": string,"name": string,"order_item_id": string,"org_id": string,"price_delta": number,"sort_order": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"location_id": string,"modifier_id": string,"name": string,"order_item_id": string,"org_id": string,"price_delta": number,"sort_order"?: number,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"location_id"?: string,"modifier_id"?: string,"name"?: string,"order_item_id"?: string,"org_id"?: string,"price_delta"?: number,"sort_order"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "order_item_modifiers_item_fkey"
      columns: ["org_id","location_id","order_item_id"]
isOneToOne: false
      referencedRelation: "order_items"
      referencedColumns: ["org_id","location_id","id"]
    },{
      foreignKeyName: "order_item_modifiers_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"order_items": {
                  Row: {
                    "created_at": string,"id": string,"item_name": string,"location_id": string,"menu_item_id": string,"note": string | null,"order_id": string,"org_id": string,"qty": number,"sent_at": string | null,"sort_order": number,"station_id": string | null,"tax_bps": number,"unit_price": number,"updated_at": string,"variant_id": string | null,"variant_name": string | null,"void_reason": string | null,"voided_at": string | null,"voided_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"item_name": string,"location_id": string,"menu_item_id": string,"note"?: string | null,"order_id": string,"org_id": string,"qty": number,"sent_at"?: string | null,"sort_order"?: number,"station_id"?: string | null,"tax_bps": number,"unit_price": number,"updated_at"?: string,"variant_id"?: string | null,"variant_name"?: string | null,"void_reason"?: string | null,"voided_at"?: string | null,"voided_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"item_name"?: string,"location_id"?: string,"menu_item_id"?: string,"note"?: string | null,"order_id"?: string,"org_id"?: string,"qty"?: number,"sent_at"?: string | null,"sort_order"?: number,"station_id"?: string | null,"tax_bps"?: number,"unit_price"?: number,"updated_at"?: string,"variant_id"?: string | null,"variant_name"?: string | null,"void_reason"?: string | null,"voided_at"?: string | null,"voided_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "order_items_order_fkey"
      columns: ["org_id","location_id","order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["org_id","location_id","id"]
    },{
      foreignKeyName: "order_items_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_items_station_fkey"
      columns: ["org_id","location_id","station_id"]
isOneToOne: false
      referencedRelation: "kitchen_stations"
      referencedColumns: ["org_id","location_id","id"]
    },{
      foreignKeyName: "order_items_voided_by_fkey"
      columns: ["org_id","voided_by"]
isOneToOne: false
      referencedRelation: "organization_members"
      referencedColumns: ["org_id","id"]
    }
                  ]
                },"orders": {
                  Row: {
                    "business_date": string,"channel": string,"created_at": string,"id": string,"location_id": string,"locked_for_billing": boolean,"order_number": number,"org_id": string,"paid_at": string | null,"status": string,"table_id": string | null,"updated_at": string,"version": number,"void_reason": string | null,"voided_at": string | null,"voided_by": string | null,"waiter_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "business_date": string,"channel": string,"created_at"?: string,"id"?: string,"location_id": string,"locked_for_billing"?: boolean,"order_number": number,"org_id": string,"paid_at"?: string | null,"status"?: string,"table_id"?: string | null,"updated_at"?: string,"version"?: number,"void_reason"?: string | null,"voided_at"?: string | null,"voided_by"?: string | null,"waiter_id"?: string | null
                  }
                  Update: {
                    "business_date"?: string,"channel"?: string,"created_at"?: string,"id"?: string,"location_id"?: string,"locked_for_billing"?: boolean,"order_number"?: number,"org_id"?: string,"paid_at"?: string | null,"status"?: string,"table_id"?: string | null,"updated_at"?: string,"version"?: number,"void_reason"?: string | null,"voided_at"?: string | null,"voided_by"?: string | null,"waiter_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "orders_location_fkey"
      columns: ["org_id","location_id"]
isOneToOne: false
      referencedRelation: "location_menu_items"
      referencedColumns: ["org_id","location_id"]
    },{
      foreignKeyName: "orders_location_fkey"
      columns: ["org_id","location_id"]
isOneToOne: false
      referencedRelation: "location_menu_variants"
      referencedColumns: ["org_id","location_id"]
    },{
      foreignKeyName: "orders_location_fkey"
      columns: ["org_id","location_id"]
isOneToOne: false
      referencedRelation: "locations"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "orders_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "orders_table_fkey"
      columns: ["org_id","location_id","table_id"]
isOneToOne: false
      referencedRelation: "tables"
      referencedColumns: ["org_id","location_id","id"]
    },{
      foreignKeyName: "orders_voided_by_fkey"
      columns: ["org_id","voided_by"]
isOneToOne: false
      referencedRelation: "organization_members"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "orders_waiter_fkey"
      columns: ["org_id","waiter_id"]
isOneToOne: false
      referencedRelation: "organization_members"
      referencedColumns: ["org_id","id"]
    }
                  ]
                },"org_branding": {
                  Row: {
                    "created_at": string,"logo_url": string | null,"org_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"logo_url"?: string | null,"org_id": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"logo_url"?: string | null,"org_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "org_branding_org_id_fkey"
      columns: ["org_id"]
isOneToOne: true
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"organization_members": {
                  Row: {
                    "all_locations": boolean,"created_at": string,"deactivated_at": string | null,"id": string,"org_id": string,"role_id": string,"status": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "all_locations"?: boolean,"created_at"?: string,"deactivated_at"?: string | null,"id"?: string,"org_id": string,"role_id": string,"status"?: string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "all_locations"?: boolean,"created_at"?: string,"deactivated_at"?: string | null,"id"?: string,"org_id"?: string,"role_id"?: string,"status"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "organization_members_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "organization_members_role_fkey"
      columns: ["org_id","role_id"]
isOneToOne: false
      referencedRelation: "roles"
      referencedColumns: ["org_id","id"]
    }
                  ]
                },"organizations": {
                  Row: {
                    "brand_accent": string | null,"brand_primary": string | null,"created_at": string,"currency": string,"id": string,"logo_path": string | null,"name": string,"onboarding_completed_at": string | null,"onboarding_step": string,"slug": string,"status": string,"timezone": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "brand_accent"?: string | null,"brand_primary"?: string | null,"created_at"?: string,"currency"?: string,"id"?: string,"logo_path"?: string | null,"name": string,"onboarding_completed_at"?: string | null,"onboarding_step"?: string,"slug": string,"status"?: string,"timezone"?: string,"updated_at"?: string
                  }
                  Update: {
                    "brand_accent"?: string | null,"brand_primary"?: string | null,"created_at"?: string,"currency"?: string,"id"?: string,"logo_path"?: string | null,"name"?: string,"onboarding_completed_at"?: string | null,"onboarding_step"?: string,"slug"?: string,"status"?: string,"timezone"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"packages": {
                  Row: {
                    "created_at": string,"currency": string,"description": string | null,"feature_advanced_reports": boolean,"feature_csv_export": boolean,"feature_custom_domain": boolean,"feature_custom_roles": boolean,"feature_customers": boolean,"feature_loyalty": boolean,"feature_online_payments": boolean,"feature_reservations": boolean,"feature_staff_schedules": boolean,"feature_theme_customization": boolean,"id": string,"is_active": boolean,"is_default": boolean,"is_public": boolean,"key": string,"max_locations": number | null,"max_staff": number | null,"max_tables": number | null,"name": string,"price_monthly": number,"price_yearly": number,"sort_order": number,"trial_days": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"currency"?: string,"description"?: string | null,"feature_advanced_reports"?: boolean,"feature_csv_export"?: boolean,"feature_custom_domain"?: boolean,"feature_custom_roles"?: boolean,"feature_customers"?: boolean,"feature_loyalty"?: boolean,"feature_online_payments"?: boolean,"feature_reservations"?: boolean,"feature_staff_schedules"?: boolean,"feature_theme_customization"?: boolean,"id"?: string,"is_active"?: boolean,"is_default"?: boolean,"is_public"?: boolean,"key": string,"max_locations"?: number | null,"max_staff"?: number | null,"max_tables"?: number | null,"name": string,"price_monthly"?: number,"price_yearly"?: number,"sort_order"?: number,"trial_days"?: number,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"currency"?: string,"description"?: string | null,"feature_advanced_reports"?: boolean,"feature_csv_export"?: boolean,"feature_custom_domain"?: boolean,"feature_custom_roles"?: boolean,"feature_customers"?: boolean,"feature_loyalty"?: boolean,"feature_online_payments"?: boolean,"feature_reservations"?: boolean,"feature_staff_schedules"?: boolean,"feature_theme_customization"?: boolean,"id"?: string,"is_active"?: boolean,"is_default"?: boolean,"is_public"?: boolean,"key"?: string,"max_locations"?: number | null,"max_staff"?: number | null,"max_tables"?: number | null,"name"?: string,"price_monthly"?: number,"price_yearly"?: number,"sort_order"?: number,"trial_days"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"permissions": {
                  Row: {
                    "created_at": string,"key": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"key": string
                  }
                  Update: {
                    "created_at"?: string,"key"?: string
                  }
                  Relationships: [
                    
                  ]
                },"platform_admins": {
                  Row: {
                    "created_at": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"platform_settings": {
                  Row: {
                    "created_at": string,"description": string | null,"key": string,"updated_at": string,"updated_by": string | null,"value": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"description"?: string | null,"key": string,"updated_at"?: string,"updated_by"?: string | null,"value": NonNullable<Json>
                  }
                  Update: {
                    "created_at"?: string,"description"?: string | null,"key"?: string,"updated_at"?: string,"updated_by"?: string | null,"value"?: NonNullable<Json>
                  }
                  Relationships: [
                    
                  ]
                },"profiles": {
                  Row: {
                    "avatar_url": string | null,"created_at": string,"email": string | null,"full_name": string | null,"id": string,"locale": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "avatar_url"?: string | null,"created_at"?: string,"email"?: string | null,"full_name"?: string | null,"id": string,"locale"?: string,"updated_at"?: string
                  }
                  Update: {
                    "avatar_url"?: string | null,"created_at"?: string,"email"?: string | null,"full_name"?: string | null,"id"?: string,"locale"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"reserved_slugs": {
                  Row: {
                    "created_at": string,"slug": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"slug": string
                  }
                  Update: {
                    "created_at"?: string,"slug"?: string
                  }
                  Relationships: [
                    
                  ]
                },"role_permissions": {
                  Row: {
                    "created_at": string,"org_id": string,"permission_key": string,"role_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"org_id": string,"permission_key": string,"role_id": string
                  }
                  Update: {
                    "created_at"?: string,"org_id"?: string,"permission_key"?: string,"role_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "role_permissions_permission_key_fkey"
      columns: ["permission_key"]
isOneToOne: false
      referencedRelation: "permissions"
      referencedColumns: ["key"]
    },{
      foreignKeyName: "role_permissions_role_fkey"
      columns: ["org_id","role_id"]
isOneToOne: false
      referencedRelation: "roles"
      referencedColumns: ["org_id","id"]
    }
                  ]
                },"roles": {
                  Row: {
                    "created_at": string,"description": string | null,"id": string,"is_system": boolean,"name": string,"org_id": string,"system_key": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"description"?: string | null,"id"?: string,"is_system"?: boolean,"name": string,"org_id": string,"system_key"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"description"?: string | null,"id"?: string,"is_system"?: boolean,"name"?: string,"org_id"?: string,"system_key"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "roles_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"sample_data_runs": {
                  Row: {
                    "created_at": string,"created_by": string | null,"language": string,"location_id": string,"org_id": string,"tables_created": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"language": string,"location_id": string,"org_id": string,"tables_created"?: number
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"language"?: string,"location_id"?: string,"org_id"?: string,"tables_created"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "sample_data_runs_location_fkey"
      columns: ["org_id","location_id"]
isOneToOne: false
      referencedRelation: "location_menu_items"
      referencedColumns: ["org_id","location_id"]
    },{
      foreignKeyName: "sample_data_runs_location_fkey"
      columns: ["org_id","location_id"]
isOneToOne: false
      referencedRelation: "location_menu_variants"
      referencedColumns: ["org_id","location_id"]
    },{
      foreignKeyName: "sample_data_runs_location_fkey"
      columns: ["org_id","location_id"]
isOneToOne: false
      referencedRelation: "locations"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "sample_data_runs_org_id_fkey"
      columns: ["org_id"]
isOneToOne: true
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"staff_invitation_locations": {
                  Row: {
                    "created_at": string,"invitation_id": string,"location_id": string,"org_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"invitation_id": string,"location_id": string,"org_id": string
                  }
                  Update: {
                    "created_at"?: string,"invitation_id"?: string,"location_id"?: string,"org_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "staff_invitation_locations_invitation_fkey"
      columns: ["org_id","invitation_id"]
isOneToOne: false
      referencedRelation: "staff_invitations"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "staff_invitation_locations_location_fkey"
      columns: ["org_id","location_id"]
isOneToOne: false
      referencedRelation: "location_menu_items"
      referencedColumns: ["org_id","location_id"]
    },{
      foreignKeyName: "staff_invitation_locations_location_fkey"
      columns: ["org_id","location_id"]
isOneToOne: false
      referencedRelation: "location_menu_variants"
      referencedColumns: ["org_id","location_id"]
    },{
      foreignKeyName: "staff_invitation_locations_location_fkey"
      columns: ["org_id","location_id"]
isOneToOne: false
      referencedRelation: "locations"
      referencedColumns: ["org_id","id"]
    }
                  ]
                },"staff_invitations": {
                  Row: {
                    "accepted_at": string | null,"accepted_by": string | null,"all_locations": boolean,"created_at": string,"email": string,"expires_at": string,"id": string,"invited_by": string | null,"org_id": string,"revoked_at": string | null,"role_id": string | null,"token_hash": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string | null,"accepted_by"?: string | null,"all_locations"?: boolean,"created_at"?: string,"email": string,"expires_at": string,"id"?: string,"invited_by"?: string | null,"org_id": string,"revoked_at"?: string | null,"role_id"?: string | null,"token_hash": string,"updated_at"?: string
                  }
                  Update: {
                    "accepted_at"?: string | null,"accepted_by"?: string | null,"all_locations"?: boolean,"created_at"?: string,"email"?: string,"expires_at"?: string,"id"?: string,"invited_by"?: string | null,"org_id"?: string,"revoked_at"?: string | null,"role_id"?: string | null,"token_hash"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "staff_invitations_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "staff_invitations_role_fkey"
      columns: ["org_id","role_id"]
isOneToOne: false
      referencedRelation: "roles"
      referencedColumns: ["org_id","id"]
    }
                  ]
                },"station_category_routes": {
                  Row: {
                    "category_id": string,"created_at": string,"location_id": string,"org_id": string,"station_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "category_id": string,"created_at"?: string,"location_id": string,"org_id": string,"station_id": string,"updated_at"?: string
                  }
                  Update: {
                    "category_id"?: string,"created_at"?: string,"location_id"?: string,"org_id"?: string,"station_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "station_category_routes_category_fkey"
      columns: ["org_id","category_id"]
isOneToOne: false
      referencedRelation: "menu_categories"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "station_category_routes_station_fkey"
      columns: ["org_id","location_id","station_id"]
isOneToOne: false
      referencedRelation: "kitchen_stations"
      referencedColumns: ["org_id","location_id","id"]
    }
                  ]
                },"subscriptions": {
                  Row: {
                    "canceled_at": string | null,"created_at": string,"current_period_end": string | null,"current_period_start": string,"id": string,"org_id": string,"package_id": string,"status": string,"trial_ends_at": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "canceled_at"?: string | null,"created_at"?: string,"current_period_end"?: string | null,"current_period_start"?: string,"id"?: string,"org_id": string,"package_id": string,"status": string,"trial_ends_at"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "canceled_at"?: string | null,"created_at"?: string,"current_period_end"?: string | null,"current_period_start"?: string,"id"?: string,"org_id"?: string,"package_id"?: string,"status"?: string,"trial_ends_at"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "subscriptions_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "subscriptions_package_id_fkey"
      columns: ["package_id"]
isOneToOne: false
      referencedRelation: "packages"
      referencedColumns: ["id"]
    }
                  ]
                },"tables": {
                  Row: {
                    "area_id": string,"capacity": number,"created_at": string,"id": string,"is_active": boolean,"label": string,"location_id": string,"org_id": string,"pos_x": number,"pos_y": number,"qr_token": string,"rotation": number,"service_status": string,"shape": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "area_id": string,"capacity": number,"created_at"?: string,"id"?: string,"is_active"?: boolean,"label": string,"location_id": string,"org_id": string,"pos_x"?: number,"pos_y"?: number,"qr_token"?: string,"rotation"?: number,"service_status"?: string,"shape"?: string,"updated_at"?: string
                  }
                  Update: {
                    "area_id"?: string,"capacity"?: number,"created_at"?: string,"id"?: string,"is_active"?: boolean,"label"?: string,"location_id"?: string,"org_id"?: string,"pos_x"?: number,"pos_y"?: number,"qr_token"?: string,"rotation"?: number,"service_status"?: string,"shape"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tables_area_fkey"
      columns: ["org_id","location_id","area_id"]
isOneToOne: false
      referencedRelation: "areas"
      referencedColumns: ["org_id","location_id","id"]
    }
                  ]
                }
          }
          Views: {
            "location_menu_items": {
                  Row: {
                    "category_id": string,"is_available": boolean | null,"is_hidden": boolean | null,"is_sold_out": boolean | null,"item_id": string,"location_id": string,"org_id": string,"price": number | null,"price_overridden": boolean | null
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "locations_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"location_menu_variants": {
                  Row: {
                    "is_available": boolean | null,"is_hidden": boolean | null,"is_sold_out": boolean | null,"item_id": string,"location_id": string,"org_id": string,"price": number | null,"price_overridden": boolean | null,"variant_id": string
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "locations_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Functions: {
            "accept_invitation":
{ Args: { "p_token": string }; Returns: {
              "joined_member_id": string,"joined_org_id": string,"joined_org_slug": string
            }[]
                           },
"admin_archive_package":
{ Args: { "p_actor_id": string,"p_package_id": string }; Returns: undefined
                           },
"admin_save_package":
{ Args: { "p_actor_id": string,"p_package_id": string,"p_values": Json }; Returns: string
                           },
"admin_set_default_package":
{ Args: { "p_actor_id": string,"p_package_id": string }; Returns: undefined
                           },
"admin_set_org_status":
{ Args: { "p_actor_id": string,"p_org_id": string,"p_reason": string,"p_status": string }; Returns: undefined
                           },
"admin_set_platform_setting":
{ Args: { "p_actor_id": string,"p_key": string,"p_value": Json }; Returns: undefined
                           },
"cancel_bill":
{ Args: { "p_bill_id": string,"p_org_id": string,"p_reason"?: string,"p_version": number }; Returns: undefined
                           },
"category_stations":
{ Args: { "p_location_id": string }; Returns: {
              "category_id": string,"routed_station_id": string,"station_id": string
            }[]
                           },
"change_member_role":
{ Args: { "p_member_id": string,"p_role_id": string }; Returns: undefined
                           },
"clear_menu_image_paths":
{ Args: { "p_org_id": string,"p_paths": (string)[] }; Returns: number
                           },
"create_area":
{ Args: { "p_location_id": string,"p_name": string }; Returns: string
                           },
"create_bill":
{ Args: { "p_actor_id": string,"p_bill": Json,"p_location_id": string,"p_orders": Json,"p_org_id": string }; Returns: string
                           },
"create_location":
{ Args: { "p_address"?: string,"p_currency"?: string,"p_name": string,"p_org_id": string,"p_service_charge_bps"?: number,"p_tax_bps"?: number,"p_tax_inclusive"?: boolean,"p_tax_on_service"?: boolean,"p_timezone"?: string }; Returns: string
                           },
"create_organization":
{ Args: { "p_address"?: string,"p_location_name"?: string,"p_name": string,"p_service_charge_bps"?: number,"p_slug": string,"p_tax_bps"?: number,"p_tax_on_service"?: boolean,"p_timezone"?: string }; Returns: {
              "new_org_id": string,"new_org_slug": string
            }[]
                           },
"create_role":
{ Args: { "p_description": string,"p_name": string,"p_org_id": string,"p_permission_keys": (string)[] }; Returns: string
                           },
"create_sample_data":
{ Args: { "p_language": string,"p_location_id": string,"p_org_id": string }; Returns: {
              "already_done": boolean,"items_created": number,"tables_created": number,"tables_requested": number
            }[]
                           },
"create_staff_invitation":
{ Args: { "p_all_locations": boolean,"p_email": string,"p_location_ids": (string)[],"p_org_id": string,"p_role_id": string,"p_token_hash": string }; Returns: string
                           },
"create_station":
{ Args: { "p_location_id": string,"p_name": string }; Returns: string
                           },
"create_table":
{ Args: { "p_area_id": string,"p_capacity": number,"p_label": string,"p_location_id": string,"p_rotation"?: number,"p_shape"?: string,"p_x"?: number,"p_y"?: number }; Returns: string
                           },
"delete_modifier_group":
{ Args: { "p_group_id": string,"p_org_id": string }; Returns: undefined
                           },
"delete_role":
{ Args: { "p_role_id": string }; Returns: undefined
                           },
"get_invitation_preview":
{ Args: { "p_token": string }; Returns: {
              "org_name": string,"org_slug": string,"role_name": string,"status": string
            }[]
                           },
"get_org_package":
{ Args: { "p_org_id": string }; Returns: {
              "current_period_end": string,"features": Json,"max_locations": number,"max_staff": number,"max_tables": number,"package_key": string,"package_name": string,"subscription_status": string,"trial_ends_at": string
            }[]
                           },
"get_public_packages":
{ Args: Record<PropertyKey, never>; Returns: {
              "currency": string,"description": string,"feature_advanced_reports": boolean,"feature_csv_export": boolean,"feature_custom_domain": boolean,"feature_custom_roles": boolean,"feature_customers": boolean,"feature_loyalty": boolean,"feature_online_payments": boolean,"feature_reservations": boolean,"feature_staff_schedules": boolean,"feature_theme_customization": boolean,"key": string,"max_locations": number,"max_staff": number,"max_tables": number,"name": string,"price_monthly": number,"price_yearly": number,"trial_days": number
            }[]
                           },
"get_storefront":
{ Args: { "p_slug": string }; Returns: Json
                           },
"is_slug_available":
{ Args: { "p_slug": string }; Returns: {
              "available": boolean,"reason": string
            }[]
                           },
"my_org_membership":
{ Args: { "p_org_id"?: string }; Returns: {
              "member_id": string,"member_status": string,"org_id": string,"org_name": string,"org_slug": string,"org_status": string,"role_id": string,"role_key": string,"role_name": string
            }[]
                           },
"my_permissions":
{ Args: { "p_org_id": string }; Returns: string[]
                           },
"onboarding_complete":
{ Args: { "p_org_id": string,"p_package_key"?: string }; Returns: {
              "chosen_package_key": string,"completed_at": string,"trial_end": string
            }[]
                           },
"onboarding_save_branding":
{ Args: { "p_brand_accent"?: string,"p_brand_primary"?: string,"p_logo_path"?: string,"p_org_id": string,"p_skip"?: boolean }; Returns: {
              "current_step": string,"previous_logo_path": string
            }[]
                           },
"onboarding_save_location":
{ Args: { "p_address"?: string,"p_currency"?: string,"p_name": string,"p_org_id": string,"p_service_charge_bps"?: number,"p_tax_bps"?: number,"p_tax_inclusive"?: boolean,"p_tax_on_service"?: boolean,"p_timezone"?: string }; Returns: {
              "current_step": string,"saved_location_id": string
            }[]
                           },
"platform_list_tenants":
{ Args: { "p_limit"?: number,"p_offset"?: number,"p_package_key"?: string,"p_search"?: string,"p_status"?: string }; Returns: Json
                           },
"platform_tenant_staff_usage":
{ Args: { "p_org_id": string }; Returns: number
                           },
"rename_area":
{ Args: { "p_area_id": string,"p_location_id": string,"p_name": string }; Returns: undefined
                           },
"rename_station":
{ Args: { "p_location_id": string,"p_name": string,"p_station_id": string }; Returns: undefined
                           },
"reorder_areas":
{ Args: { "p_area_ids": (string)[],"p_location_id": string }; Returns: undefined
                           },
"reorder_menu":
{ Args: { "p_ids": (string)[],"p_kind": string,"p_org_id": string,"p_parent_id"?: string }; Returns: undefined
                           },
"reorder_stations":
{ Args: { "p_location_id": string,"p_station_ids": (string)[] }; Returns: undefined
                           },
"resend_staff_invitation":
{ Args: { "p_invitation_id": string,"p_new_token_hash": string }; Returns: string
                           },
"resolve_table_qr":
{ Args: { "p_token": string }; Returns: Json
                           },
"revoke_staff_invitation":
{ Args: { "p_invitation_id": string }; Returns: undefined
                           },
"rotate_table_qr":
{ Args: { "p_location_id": string,"p_table_id": string }; Returns: undefined
                           },
"save_first_location":
{ Args: { "p_address"?: string,"p_currency"?: string,"p_name": string,"p_org_id": string,"p_service_charge_bps"?: number,"p_tax_bps"?: number,"p_tax_inclusive"?: boolean,"p_tax_on_service"?: boolean,"p_timezone"?: string }; Returns: string
                           },
"save_menu_item":
{ Args: { "p_category_id": string,"p_description": string,"p_dietary_tags": (string)[],"p_group_ids"?: (string)[],"p_is_published": boolean,"p_item_id": string,"p_name": string,"p_org_id": string,"p_price": number,"p_tax_bps": number,"p_variants"?: Json }; Returns: string
                           },
"save_modifier_group":
{ Args: { "p_group_id": string,"p_max_select": number,"p_min_select": number,"p_modifiers"?: Json,"p_name": string,"p_org_id": string }; Returns: string
                           },
"save_table_positions":
{ Args: { "p_area_id": string,"p_location_id": string,"p_positions": Json }; Returns: undefined
                           },
"set_area_active":
{ Args: { "p_active": boolean,"p_area_id": string,"p_location_id": string }; Returns: undefined
                           },
"set_category_station":
{ Args: { "p_category_id": string,"p_location_id": string,"p_station_id": string }; Returns: undefined
                           },
"set_default_station":
{ Args: { "p_location_id": string,"p_station_id": string }; Returns: undefined
                           },
"set_location_active":
{ Args: { "p_active": boolean,"p_location_id": string,"p_org_id": string,"p_reason"?: string }; Returns: undefined
                           },
"set_member_all_locations":
{ Args: { "p_member_id": string }; Returns: undefined
                           },
"set_member_locations":
{ Args: { "p_location_ids": (string)[],"p_member_id": string }; Returns: undefined
                           },
"set_member_status":
{ Args: { "p_member_id": string,"p_status": string }; Returns: string
                           },
"set_menu_item_image":
{ Args: { "p_item_id": string,"p_org_id": string,"p_path"?: string }; Returns: string
                           },
"set_menu_override":
{ Args: { "p_is_available"?: boolean,"p_item_id": string,"p_location_id": string,"p_price_override"?: number,"p_variant_id"?: string }; Returns: undefined
                           },
"set_menu_sold_out":
{ Args: { "p_item_id": string,"p_location_id": string,"p_sold_out"?: boolean,"p_variant_id"?: string }; Returns: undefined
                           },
"set_station_active":
{ Args: { "p_active": boolean,"p_location_id": string,"p_station_id": string }; Returns: undefined
                           },
"set_table_active":
{ Args: { "p_active": boolean,"p_location_id": string,"p_table_id": string }; Returns: undefined
                           },
"stale_menu_images":
{ Args: { "p_org_id": string }; Returns: string[]
                           },
"station_for_category":
{ Args: { "p_category_id": string,"p_location_id": string }; Returns: string
                           },
"update_location":
{ Args: { "p_address"?: string,"p_currency"?: string,"p_location_id": string,"p_name": string,"p_org_id": string,"p_service_charge_bps"?: number,"p_tax_bps"?: number,"p_tax_inclusive"?: boolean,"p_tax_on_service"?: boolean,"p_timezone"?: string }; Returns: undefined
                           },
"update_role":
{ Args: { "p_description": string,"p_name": string,"p_permission_keys": (string)[],"p_role_id": string }; Returns: undefined
                           },
"update_table":
{ Args: { "p_area_id": string,"p_capacity": number,"p_label": string,"p_location_id": string,"p_table_id": string }; Returns: undefined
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

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            
          }
        }
} as const
