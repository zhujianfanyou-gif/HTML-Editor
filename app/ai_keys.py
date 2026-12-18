"""Write-only configuration for AI provider keys on the local server."""

import json
import os
from hashlib import sha256
from pathlib import Path
from tempfile import NamedTemporaryFile
from threading import RLock

from ai_review import PROVIDER_MODELS, check_provider, valid_model_id, validate_api_key


class KeyStore:
    def __init__(self, directory=None):
        local = os.getenv("LOCALAPPDATA")
        self.directory = directory or (Path(local) / "HTMLPageOrganizer" if local else None)
        self._session = {}
        self._catalogs = {}
        self._lock = RLock()

    @property
    def can_persist(self):
        if os.name != "nt" or self.directory is None:
            return False
        try:
            import win32crypt  # noqa: F401
        except ImportError:
            return False
        return True

    def _file(self, provider):
        if not isinstance(provider, str) or provider not in PROVIDER_MODELS:
            raise ValueError("请选择 Gemini 或 DeepSeek。")
        return self.directory / f"{provider}.key.dpapi" if self.directory else None

    def credential(self, provider):
        file = self._file(provider)
        with self._lock:
            if provider in self._session:
                entry = self._session[provider]
                return entry if isinstance(entry,dict) else {"key":entry,"model":PROVIDER_MODELS[provider],"imageInput":None}
            if file is None or not file.is_file():
                return None
            if not self.can_persist:
                raise ValueError("当前环境无法读取 Windows 加密保存的密钥。")
            try:
                import win32crypt

                with file.open("rb") as stream:
                    encrypted = stream.read(16385)
                if not encrypted or len(encrypted) > 16384:
                    raise ValueError
                _, raw = win32crypt.CryptUnprotectData(encrypted, None, None, None, 1)
                decoded = raw.decode("ascii")
                if not decoded.startswith("{"):
                    return {"key":validate_api_key(decoded),"model":PROVIDER_MODELS[provider],"imageInput":None}
                entry = json.loads(decoded)
                image_input = entry.get("imageInput")
                return {"key":validate_api_key(entry.get("key")),"model":entry["model"] if valid_model_id(entry.get("model")) else PROVIDER_MODELS[provider],
                        "imageInput":image_input if isinstance(image_input,bool) else None}
            except Exception:
                raise ValueError("无法读取 Windows 保存的密钥，请重新填入或清除。") from None

    def get(self,provider):
        entry = self.credential(provider)
        return entry["key"] if entry else None

    def _catalog(self, provider, key):
        return self._catalogs.get(provider,{}).get(sha256(key.encode("ascii")).digest(),[])

    def _model_details(self, provider, key, model):
        selected = next((item for item in self._catalog(provider,key) if item["id"] == model),None)
        if selected is None:
            raise ValueError("请使用这把密钥测试连接，再从其模型列表中选择。")
        return selected

    def status(self):
        results = {}
        with self._lock:
            for provider, model in PROVIDER_MODELS.items():
                record = {"model":model,"storage":"none","models":[]}
                try:
                    entry = self.credential(provider)
                    if entry:
                        record.update(model=entry["model"],storage="session" if provider in self._session else "windows",
                                      models=self._catalog(provider,entry["key"]))
                except ValueError:
                    record["storage"] = "unreadable"
                results[provider] = record
        return {"providers": results, "canPersist": self.can_persist}

    def save(self, provider, key, persist=False, model=None):
        key = validate_api_key(key)
        file = self._file(provider)
        with self._lock:
            if model is not None:
                selected = self._model_details(provider,key,model)
                entry = {"key":key,"model":selected["id"],"imageInput":selected["imageInput"]}
            else:
                try:
                    old = self.credential(provider)
                except ValueError:
                    old = None
                entry = old if old and old["key"] == key else {"key":key,"model":PROVIDER_MODELS[provider],"imageInput":None}
            self._write(provider,file,entry,persist)

    def _write(self,provider,file,entry,persist):
        if not persist:
            self._remove_file(file)
            self._session[provider] = entry
            return
        if not self.can_persist:
            raise ValueError("Windows 加密保存不可用，仍可使用本次运行模式。")
        staged = None
        try:
            import win32crypt

            protected = win32crypt.CryptProtectData(json.dumps(entry).encode("ascii"), "HTML Page Organizer", None, None, None, 1)
            file.parent.mkdir(parents=True, exist_ok=True)
            with NamedTemporaryFile(dir=file.parent, prefix=".key-", delete=False) as temp:
                staged = Path(temp.name)
                temp.write(protected)
            staged.replace(file)
            self._session.pop(provider, None)
        except Exception:
            raise ValueError("无法写入 Windows 加密密钥。请取消保留选项后重试。") from None
        finally:
            if staged is not None:
                try:
                    staged.unlink(missing_ok=True)
                except OSError:
                    pass

    def _remove_file(self,file):
        if file is not None:
            try:
                file.unlink(missing_ok=True)
            except OSError:
                raise ValueError("Windows 加密密钥无法清除，请检查文件权限。") from None

    def clear(self, provider):
        with self._lock:
            self._remove_file(self._file(provider))
            self._session.pop(provider, None)
            self._catalogs.pop(provider, None)

    def select_model(self,provider,model):
        with self._lock:
            entry = self.credential(provider)
            if not entry:
                raise ValueError("请先保存该服务商的密钥。")
            selected = self._model_details(provider,entry["key"],model)
            self._write(provider,self._file(provider),{**entry,"model":selected["id"],"imageInput":selected["imageInput"]},
                        provider not in self._session)

    def handle(self, request):
        if not isinstance(request, dict):
            raise ValueError("密钥管理请求无效。")
        action = request.get("action")
        if action == "status":
            return self.status()
        provider = request.get("provider")
        self._file(provider)
        if action == "save":
            self.save(provider, request.get("key"), request.get("persist") is True, request.get("model"))
        elif action == "clear":
            self.clear(provider)
        elif action == "test":
            candidate = request.get("key")
            key = validate_api_key(candidate if candidate else self.get(provider))
            result = check_provider(provider,key)
            with self._lock:
                catalog = self._catalogs.setdefault(provider,{})
                identity = sha256(key.encode("ascii")).digest()
                catalog.pop(identity,None)
                catalog[identity] = result["models"]
                if len(catalog) > 2:
                    catalog.pop(next(iter(catalog)))
            return result
        elif action == "select-model":
            self.select_model(provider,request.get("model"))
        else:
            raise ValueError("密钥管理操作无效。")
        return self.status()
