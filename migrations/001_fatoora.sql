CREATE TABLE devices (
    id uuid PRIMARY KEY,
    next_icv bigint NOT NULL DEFAULT 1 CHECK (next_icv BETWEEN 1 AND 9007199254740992),
    previous_hash text NOT NULL CHECK (length(previous_hash) IN (44, 88)),
    active_uuid uuid
);

CREATE TABLE invoices (
    device_id uuid NOT NULL REFERENCES devices(id),
    icv bigint NOT NULL CHECK (icv BETWEEN 1 AND 9007199254740991),
    uuid uuid PRIMARY KEY,
    request_key uuid NOT NULL UNIQUE,
    original_xml text NOT NULL CHECK (octet_length(original_xml) BETWEEN 1 AND 1048576),
    invoice_hash text NOT NULL CHECK (length(invoice_hash) = 44),
    xml_hash text NOT NULL CHECK (length(xml_hash) = 44),
    pih text NOT NULL CHECK (length(pih) IN (44, 88)),
    net numeric(18,2) NOT NULL CHECK (net > 0),
    vat numeric(18,2) NOT NULL CHECK (vat = round(net * 0.15, 2)),
    gross numeric(18,2) NOT NULL CHECK (gross = net + vat),
    issued_at timestamptz NOT NULL,
    status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'CLEARED', 'REJECTED', 'UNKNOWN')),
    codes text[] NOT NULL DEFAULT '{}' CHECK (cardinality(codes) <= 128),
    stamped_xml text CHECK (octet_length(stamped_xml) BETWEEN 1 AND 1048576),
    cleared_at timestamptz,
    UNIQUE (device_id, icv),
    UNIQUE (device_id, uuid),
    CHECK ((status = 'CLEARED') = (stamped_xml IS NOT NULL)),
    CHECK ((status = 'CLEARED') = (cleared_at IS NOT NULL))
);

ALTER TABLE devices ADD CONSTRAINT devices_active_invoice
    FOREIGN KEY (id, active_uuid) REFERENCES invoices(device_id, uuid);

CREATE FUNCTION protect_fatoora_invoice() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'Issued invoice history cannot be deleted';
    END IF;
    IF ROW(NEW.device_id, NEW.icv, NEW.uuid, NEW.request_key, NEW.original_xml,
           NEW.invoice_hash, NEW.xml_hash, NEW.pih, NEW.net, NEW.vat, NEW.gross, NEW.issued_at)
       IS DISTINCT FROM
       ROW(OLD.device_id, OLD.icv, OLD.uuid, OLD.request_key, OLD.original_xml,
           OLD.invoice_hash, OLD.xml_hash, OLD.pih, OLD.net, OLD.vat, OLD.gross, OLD.issued_at) THEN
        RAISE EXCEPTION 'Issued invoice content is immutable';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER invoice_immutable BEFORE UPDATE OR DELETE ON invoices
    FOR EACH ROW EXECUTE FUNCTION protect_fatoora_invoice();
