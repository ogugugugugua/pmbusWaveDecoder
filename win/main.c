// Offline Win64 launcher. Only the application is written to LocalAppData.
// No server, telemetry, remote dependencies or web API calls.
#define UNICODE
#define _UNICODE
#include <windows.h>
#include <shlobj.h>
#include <shlwapi.h>
#include <strsafe.h>
static int fail(void) {
    MessageBoxW(NULL,L"Could not start the local workspace. Open PMBus.html in Edge or Chrome.",
                L"PMBus Analyzer",MB_ICONERROR);
    return 1;
}
int WINAPI wWinMain(HINSTANCE inst,HINSTANCE old,LPWSTR args,int show) {
    WCHAR dir[MAX_PATH], path[MAX_PATH], edge[MAX_PATH], url[2048], params[2200];
    DWORD size=sizeof(edge), len=2048, wrote=0;
    HRSRC res=FindResourceW(inst,MAKEINTRESOURCEW(101),RT_RCDATA);
    if(!res)return fail();
    DWORD n=SizeofResource(inst,res);
    void *bytes=LockResource(LoadResource(inst,res));
    if(!n||!bytes||FAILED(SHGetFolderPathW(NULL,CSIDL_LOCAL_APPDATA|CSIDL_FLAG_CREATE,NULL,0,dir)))return fail();
    if(FAILED(StringCchCatW(dir,MAX_PATH,L"\\PMBusAnalyzer")))return fail();
    if(!CreateDirectoryW(dir,NULL)&&GetLastError()!=ERROR_ALREADY_EXISTS)return fail();
    if(FAILED(StringCchPrintfW(path,MAX_PATH,L"%ls\\PMBus.html",dir)))return fail();
    HANDLE f=CreateFileW(path,GENERIC_WRITE,FILE_SHARE_READ,NULL,CREATE_ALWAYS,FILE_ATTRIBUTE_NORMAL,NULL);
    if(f==INVALID_HANDLE_VALUE)return fail();
    BOOL ok=WriteFile(f,bytes,n,&wrote,NULL);
    CloseHandle(f);
    if(!ok||n!=wrote)return fail();
    if(RegGetValueW(HKEY_LOCAL_MACHINE,L"SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\msedge.exe",
        NULL,RRF_RT_REG_SZ,NULL,edge,&size)==ERROR_SUCCESS &&
        SUCCEEDED(UrlCreateFromPathW(path,url,&len,0)) &&
        SUCCEEDED(StringCchPrintfW(params,2200,L"--app=\"%ls\"",url)) &&
        (INT_PTR)ShellExecuteW(NULL,L"open",edge,params,NULL,SW_SHOWNORMAL)>32)return 0;
    return (INT_PTR)ShellExecuteW(NULL,L"open",path,NULL,NULL,SW_SHOWNORMAL)>32?0:fail();
}
