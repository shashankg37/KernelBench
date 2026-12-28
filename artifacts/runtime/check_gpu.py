import modal

app = modal.App.lookup("kernelbench-sandbox", create_if_missing=True)
sandbox = modal.Sandbox.create(
    app=app, image=modal.Image.from_name("kernelbench-gpu"),
    gpu="T4", timeout=120, block_network=True,
)
try:
    sandbox.wait_until_ready(timeout=60)
    process = sandbox.exec("python", "-c", "import torch; print(torch.cuda.get_device_name(0)); x=torch.ones(1024,device='cuda'); print('CUDA sum:',x.sum().item())")
    print(process.stdout.read())
    print(process.stderr.read())
    print("Exit:", process.wait())
finally:
    sandbox.terminate()
