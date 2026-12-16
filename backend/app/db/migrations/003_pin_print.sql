-- PosInn side tables. Additive only: no legacy table is altered.
-- Idempotent: safe to run more than once. Batches are separated by GO.

IF OBJECT_ID('dbo.PinPrinter', 'U') IS NULL
CREATE TABLE dbo.PinPrinter (
    PrinterID    INT IDENTITY(1,1) NOT NULL,
    Name         VARCHAR(100) NOT NULL,       -- friendly name shown in Masters, e.g. "Kitchen - Hot"
    StationHost  VARCHAR(100) NULL,           -- counter PC name the agent runs on, informational
    AgentPrinter VARCHAR(200) NOT NULL,       -- exact Windows printer name the agent must match
    Inactive     CHAR(1) NOT NULL CONSTRAINT DF_PinPrinter_Inactive DEFAULT 'N',
    AddedBy      VARCHAR(50) NULL,
    AddedOn      DATETIME NOT NULL CONSTRAINT DF_PinPrinter_Added DEFAULT GETDATE(),
    CONSTRAINT PK_PinPrinter PRIMARY KEY (PrinterID)
);
GO

IF OBJECT_ID('dbo.PinKCatPrinter', 'U') IS NULL
CREATE TABLE dbo.PinKCatPrinter (
    KCatID    INT NOT NULL,                   -- MstKCat.KCatID (kitchen station)
    PrinterID INT NOT NULL,                   -- PinPrinter.PrinterID
    CONSTRAINT PK_PinKCatPrinter PRIMARY KEY (KCatID)
);
GO

IF OBJECT_ID('dbo.PinBCatPrinter', 'U') IS NULL
CREATE TABLE dbo.PinBCatPrinter (
    BCatID    INT NOT NULL,                   -- MstBCat.BCatID (bill category)
    PrinterID INT NOT NULL,                   -- PinPrinter.PrinterID
    CONSTRAINT PK_PinBCatPrinter PRIMARY KEY (BCatID)
);
GO
