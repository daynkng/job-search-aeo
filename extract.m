#import <Foundation/Foundation.h>
#import <PDFKit/PDFKit.h>
#import <AppKit/AppKit.h>
int main(int argc, const char **argv) {
  @autoreleasepool {
    NSData *input = [[NSFileHandle fileHandleWithStandardInput] readDataToEndOfFile];
    if (!input.length || input.length > 10485760) return 1;
    NSString *text = nil;
    if (argc == 2 && strcmp(argv[1], "pdf")==0) {
      PDFDocument *doc = [[PDFDocument alloc] initWithData:input];
      if (!doc || doc.isLocked || doc.pageCount > 40) return 2;
      text = doc.string;
    } else {
      NSAttributedString *doc = [[NSAttributedString alloc] initWithData:input
          options:@{NSDocumentTypeDocumentAttribute:NSOfficeOpenXMLTextDocumentType}
          documentAttributes:nil error:nil];
      text = doc.string;
    }
    if (!text.length) return 3;
    [[NSFileHandle fileHandleWithStandardOutput] writeData:[text dataUsingEncoding:NSUTF8StringEncoding]];
  }
  return 0;
}
