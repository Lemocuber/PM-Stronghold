"""Run the loader check with the local Unity distribution of Mono in this standalone process."""
from pathlib import Path
import ctypes as c
import os
import sys

def run(game,exe,folder):
    managed=game/'Probably Stolen_Data/Managed'
    runtime=game/'MonoBleedingEdge'
    os.environ['MONO_PATH']=str(managed)
    os.chdir(exe.parent)
    dll=c.CDLL(str(runtime/'EmbedRuntime/mono-2.0-bdwgc.dll'))
    # Unity preloads this beside Mono. The standalone process must do the same.
    compression=c.CDLL(str(runtime/"EmbedRuntime/MonoPosixHelper.dll"))
    ptr=c.c_void_p
    string=c.c_char_p
    def method(name,ret,*args):
        fn=getattr(dll,name)
        fn.argtypes=list(args)
        fn.restype=ret
        return fn
    method('mono_set_assemblies_path',None,string)(str(managed).encode())
    method('mono_set_config_dir',None,string)(str(runtime/'etc').encode())
    method('mono_config_parse',None,string)(None)
    domain=method('mono_jit_init_version',ptr,string,string)(b'PM local loader check',b'v4.0.30319')
    if not domain:raise RuntimeError('Mono could not start')
    assembly=method('mono_domain_assembly_open',ptr,ptr,string)(domain,str(exe).encode())
    if not assembly:raise RuntimeError('Could not load test program')
    argv=(string*4)(str(exe).encode(),str(folder).encode(),str(managed).encode(),None)
    result=method('mono_jit_exec',c.c_int,ptr,ptr,c.c_int,c.POINTER(string))(domain,assembly,3,argv)
    method('mono_jit_cleanup',None,ptr)(domain)
    return result

if __name__=='__main__':
    sys.exit(run(*[Path(s).resolve() for s in sys.argv[1:]]))
