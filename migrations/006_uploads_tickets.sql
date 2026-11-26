CREATE TABLE files(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), kind text NOT NULL CHECK (kind IN ('datasheet','po','ticket')), owner_id uuid NOT NULL REFERENCES users, name text NOT NULL, mime text NOT NULL,
 size_bytes int NOT NULL CHECK (size_bytes > 0), sha256 text NOT NULL, scan text NOT NULL CHECK (scan IN ('clean','not_scanned')), created_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE products ADD COLUMN datasheet_file_id uuid REFERENCES files;
CREATE TABLE order_documents(file_id uuid PRIMARY KEY REFERENCES files, order_id uuid NOT NULL REFERENCES orders, po_number text, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX order_documents_order ON order_documents(order_id);
CREATE TABLE tickets(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), number text UNIQUE NOT NULL, user_id uuid NOT NULL REFERENCES users, order_id uuid REFERENCES orders, subject text NOT NULL,
 status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','pending_customer','resolved','closed')), priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal','high')),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX tickets_user ON tickets(user_id);
CREATE TABLE ticket_messages(id bigserial PRIMARY KEY, ticket_id uuid NOT NULL REFERENCES tickets, author_id uuid NOT NULL REFERENCES users, staff boolean NOT NULL, body text NOT NULL, file_id uuid REFERENCES files, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX ticket_messages_ticket ON ticket_messages(ticket_id);
CREATE TABLE ticket_files(file_id uuid PRIMARY KEY REFERENCES files, ticket_id uuid NOT NULL REFERENCES tickets);
