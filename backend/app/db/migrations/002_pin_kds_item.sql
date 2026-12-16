-- PosInn side tables. Additive only: no legacy table is altered.
-- Idempotent: safe to run more than once. Batches are separated by GO.

IF OBJECT_ID('dbo.PinKdsItem', 'U') IS NULL
CREATE TABLE dbo.PinKdsItem (
    KOTID      INT NOT NULL,                -- TrnHdrKOT.KOTID
    ItemID     INT NOT NULL,                -- TrnDtlKOT.ItemID
    Status     CHAR(1) NOT NULL,            -- N new, C cooking, R ready, S served
    StartedOn  DATETIME NULL,
    ReadyOn    DATETIME NULL,
    ServedOn   DATETIME NULL,
    UpdatedBy  VARCHAR(50) NULL,
    UpdatedOn  DATETIME NOT NULL CONSTRAINT DF_PinKdsItem_Upd DEFAULT GETDATE(),
    CONSTRAINT PK_PinKdsItem PRIMARY KEY (KOTID, ItemID)
);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name='IX_PinKdsItem_KOTID' AND object_id=OBJECT_ID('dbo.PinKdsItem'))
CREATE INDEX IX_PinKdsItem_KOTID ON dbo.PinKdsItem(KOTID);
GO
