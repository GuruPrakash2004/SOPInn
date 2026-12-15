-- PosInn side tables. Additive only: no legacy table is altered.
-- Idempotent: safe to run more than once. Batches are separated by GO.

IF OBJECT_ID('dbo.PinFloor', 'U') IS NULL
CREATE TABLE dbo.PinFloor (
    FloorID     INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_PinFloor PRIMARY KEY,
    FloorName   NVARCHAR(100) NOT NULL,
    FloorLevel  INT NOT NULL,
    LayoutKey   VARCHAR(30) NOT NULL,        -- 'grand' = modelled floor plan, 'hall' = generated hall
    Theme       VARCHAR(30) NULL,
    Width       FLOAT NOT NULL CONSTRAINT DF_PinFloor_W DEFAULT 30,
    Depth       FLOAT NOT NULL CONSTRAINT DF_PinFloor_D DEFAULT 20,
    Inactive    CHAR(1) NOT NULL CONSTRAINT DF_PinFloor_In DEFAULT 'N'
);
GO

IF OBJECT_ID('dbo.PinTableLayout', 'U') IS NULL
CREATE TABLE dbo.PinTableLayout (
    TblID    INT NOT NULL CONSTRAINT PK_PinTableLayout PRIMARY KEY,   -- MstTbl.TblID
    FloorID  INT NOT NULL,
    Zone     VARCHAR(40) NOT NULL,
    X        FLOAT NOT NULL,
    Z        FLOAT NOT NULL,
    Rot      FLOAT NOT NULL CONSTRAINT DF_PinTL_Rot DEFAULT 0,
    Shape    VARCHAR(12) NOT NULL,          -- round | rect | square | counter
    Seats    INT NOT NULL CONSTRAINT DF_PinTL_Seats DEFAULT 4
);
GO

IF OBJECT_ID('dbo.PinKdsTicket', 'U') IS NULL
CREATE TABLE dbo.PinKdsTicket (
    KOTID      INT NOT NULL,                -- TrnHdrKOT.KOTID
    KCatID     INT NOT NULL,                -- MstKCat.KCatID (kitchen station)
    Status     CHAR(1) NOT NULL,            -- N new, C cooking, R ready, S served
    StartedOn  DATETIME NULL,
    ReadyOn    DATETIME NULL,
    ServedOn   DATETIME NULL,
    UpdatedBy  VARCHAR(50) NULL,
    UpdatedOn  DATETIME NOT NULL CONSTRAINT DF_PinKds_Upd DEFAULT GETDATE(),
    CONSTRAINT PK_PinKdsTicket PRIMARY KEY (KOTID, KCatID)
);
GO

IF OBJECT_ID('dbo.PinToken', 'U') IS NULL
CREATE TABLE dbo.PinToken (
    TokenID    INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_PinToken PRIMARY KEY,
    TokenDate  DATE NOT NULL,
    TokenNo    INT NOT NULL,
    KOTID      INT NOT NULL,
    INVID      INT NULL,
    CustName   NVARCHAR(150) NULL,
    Phone      VARCHAR(20) NULL,
    PickupAt   VARCHAR(10) NULL,
    Status     CHAR(1) NOT NULL,            -- C cooking, R ready, D handed over, X cancelled
    Paid       CHAR(1) NOT NULL CONSTRAINT DF_PinToken_Paid DEFAULT 'N',
    CreatedOn  DATETIME NOT NULL CONSTRAINT DF_PinToken_On DEFAULT GETDATE(),
    CreatedBy  VARCHAR(50) NULL,
    CONSTRAINT UQ_PinToken_DayNo UNIQUE (TokenDate, TokenNo)
);
GO

IF OBJECT_ID('dbo.PinItemMedia', 'U') IS NULL
CREATE TABLE dbo.PinItemMedia (
    ItemID    INT NOT NULL CONSTRAINT PK_PinItemMedia PRIMARY KEY,     -- MstItem.ItemID
    ImageUrl  NVARCHAR(400) NULL,
    IsVeg     CHAR(1) NULL
);
GO

IF OBJECT_ID('dbo.PinAudit', 'U') IS NULL
CREATE TABLE dbo.PinAudit (
    AuditID   BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_PinAudit PRIMARY KEY,
    At        DATETIME NOT NULL CONSTRAINT DF_PinAudit_At DEFAULT GETDATE(),
    UserName  VARCHAR(50) NULL,
    Action    VARCHAR(50) NOT NULL,
    RefTable  VARCHAR(50) NULL,
    RefID     INT NULL,
    Detail    NVARCHAR(1000) NULL
);
GO

-- One row per table while PosInn has it open: scopes the open order so that very old
-- unbilled legacy KOTs on a free table are not swept into a new bill.
IF OBJECT_ID('dbo.PinTableSession', 'U') IS NULL
CREATE TABLE dbo.PinTableSession (
    TblID        INT NOT NULL CONSTRAINT PK_PinTableSession PRIMARY KEY,
    OpenedKOTID  INT NOT NULL,
    OpenedOn     DATETIME NOT NULL CONSTRAINT DF_PinTS_On DEFAULT GETDATE(),
    DiscPer      DECIMAL(9,2) NOT NULL CONSTRAINT DF_PinTS_Disc DEFAULT 0,
    BillPrintedOn DATETIME NULL
);
GO
