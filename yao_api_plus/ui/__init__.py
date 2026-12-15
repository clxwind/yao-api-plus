"""yao_api_plus.ui — 内置前端构建产物目录（dist/）。

打包时由 pyproject 的 package-data 把 dist 下的 js/css/html 一并打进 wheel，
安装后 YaoAPI(frontend_dist=None) 会默认回退到此内置产物，实现「开箱即用」。
"""
