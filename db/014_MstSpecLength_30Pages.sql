-- A SPEC can have up to 30 pages of length lines: 22 per page -> LineNo 1-660 (was 1-200, 10 pages).
-- tinyint stops at 255, so LineNo becomes smallint. It is part of the primary key and the check, so both are dropped and re-added.
-- Run once per database (dev: IT06-PC, prod: 192.168.1.22). Safe to run again.

IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('dbo.MstSpecLength') AND name = 'LineNo' AND system_type_id = TYPE_ID('tinyint'))
BEGIN
  BEGIN TRANSACTION;
  IF OBJECT_ID('dbo.CK_MstSpecLength_LineNo', 'C') IS NOT NULL ALTER TABLE dbo.MstSpecLength DROP CONSTRAINT CK_MstSpecLength_LineNo;
  ALTER TABLE dbo.MstSpecLength DROP CONSTRAINT PK_MstSpecLength;
  ALTER TABLE dbo.MstSpecLength ALTER COLUMN [LineNo] smallint NOT NULL;
  ALTER TABLE dbo.MstSpecLength ADD CONSTRAINT PK_MstSpecLength PRIMARY KEY (SpecNo, [LineNo]);
  COMMIT;
END
GO

IF OBJECT_ID('dbo.CK_MstSpecLength_LineNo', 'C') IS NOT NULL AND NOT EXISTS
   (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_MstSpecLength_LineNo' AND definition LIKE '%<=(660))')
  ALTER TABLE dbo.MstSpecLength DROP CONSTRAINT CK_MstSpecLength_LineNo;
IF OBJECT_ID('dbo.CK_MstSpecLength_LineNo', 'C') IS NULL
  ALTER TABLE dbo.MstSpecLength ADD CONSTRAINT CK_MstSpecLength_LineNo CHECK ([LineNo] BETWEEN 1 AND 660);
GO
